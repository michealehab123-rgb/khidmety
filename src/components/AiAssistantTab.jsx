import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    Sparkles, Send, Trash2, Copy, Check, Download,
    Bot, User, Users, FileSpreadsheet, MessageCircle, ExternalLink
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { STAGE_CLASSES as STAGE_CLASS_MAP } from '../constants';
import { db, collection, onSnapshot } from '../firebase';
import { filterStudentsForServant, normalizeArabic } from '../utils/dashboardHelpers';
import { askAiAssistant, parseMarkdownTables, exportAiTableToExcel } from '../services/aiAssistantService';

const createWelcomeMessage = () => ({
    id: 'welcome',
    sender: 'assistant',
    text: `سلام ونعمة يا خادم المسيح 🌸\nأنا **مساعد الخدمة الذكي 🤖**.\n\nيمكنك كتابة أي استفسار أو كشف تريده عن مخدوميك أو متابعات وتقارير الخدام أو المراجع الكنسية، وسأقوم بالبحث والرد عليك فوراً وإعداد الكشوف المناسبة.\n\nكيف يمكنني مساعدتك؟`,
    timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
});

const extractPrecedingWhatsAppDraft = (lines, linkLineIndex) => {
    if (!Array.isArray(lines) || linkLineIndex <= 0) return '';
    const collected = [];
    for (let i = linkLineIndex - 1; i >= 0; i--) {
        const rawLine = lines[i] || '';
        const trimmed = rawLine.trim();

        // Stop if we hit another WhatsApp/Markdown link or table border or separator
        if (/\]\(https?:\/\//.test(trimmed) || trimmed.startsWith('---') || trimmed.startsWith('|')) {
            break;
        }
        // Stop at explicit section headings after we already collected some text
        if (
            /^#{1,4}\s+/.test(trimmed) ||
            /^\*{0,2}(?:صيغة|رسالة\s+موجهة|موجهة\s+(?:إلى|ل)).*[:：]?\*{0,2}$/i.test(trimmed)
        ) {
            break;
        }
        if (!trimmed) {
            if (collected.length > 0) {
                // Allow a single blank line inside multi-paragraph message if previous non-empty isn't a header
                const prevNonEmpty = lines.slice(0, i).reverse().find((l) => l.trim());
                if (!prevNonEmpty || /^#{1,4}\s+/.test(prevNonEmpty.trim()) || /\]\(https?:\/\//.test(prevNonEmpty)) {
                    break;
                }
                collected.unshift('');
            }
            continue;
        }

        const cleanedLine = trimmed
            .replace(/^[-*]\s+/, '')
            .replace(/^\*{1,2}(.+?)\*{1,2}$/, '$1')
            .replace(/^[""«]+|[""»]+$/g, '')
            .trim();

        if (cleanedLine) {
            collected.unshift(cleanedLine);
        }
    }

    return collected.join('\n').trim().slice(0, 1200);
};

export default function AiAssistantTab({ allStudents = [] }) {
    const { servant, isGeneralAdmin, isStageServant, authorizedClasses } = useAuth();

    const chatStorageKey = useMemo(() => {
        const accountId = servant?.id || (isGeneralAdmin ? 'general_admin' : 'guest');
        return `ai_assistant_chat_history_${accountId}`;
    }, [servant?.id, isGeneralAdmin]);

    const [messages, setMessages] = useState(() => {
        const saved = sessionStorage.getItem(chatStorageKey);
        if (saved) {
            try { return JSON.parse(saved); } catch { /* ignore */ }
        }
        return [createWelcomeMessage()];
    });

    // Reload isolated chat history when switching accounts
    const activeStorageKeyRef = useRef(chatStorageKey);
    useEffect(() => {
        if (activeStorageKeyRef.current === chatStorageKey) return;
        activeStorageKeyRef.current = chatStorageKey;
        const saved = sessionStorage.getItem(chatStorageKey);
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    setMessages(parsed);
                    return;
                }
            } catch { /* ignore */ }
        }
        setMessages([createWelcomeMessage()]);
    }, [chatStorageKey]);

    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [copiedId, setCopiedId] = useState(null);

    const messagesEndRef = useRef(null);
    const inputRef = useRef(null);

    // Save chat history per account to session storage
    useEffect(() => {
        try {
            sessionStorage.setItem(chatStorageKey, JSON.stringify(messages));
        } catch {
            // ignore quota errors
        }
    }, [messages, chatStorageKey]);

    // Scroll to bottom when messages change
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isLoading]);

    // ── Fallback fetch for students if parent component list is not ready ──
    const [internalStudents, setInternalStudents] = useState([]);
    useEffect(() => {
        if (allStudents && allStudents.length > 0) return;
        const unsub = onSnapshot(collection(db, 'students'), (snap) => {
            const list = snap.docs
                .map(d => ({ id: d.id, ...d.data() }))
                .filter(s => s.isDeleted !== true);
            setInternalStudents(list);
        }, (err) => {
            console.error("Error fetching students in AiAssistantTab:", err);
        });
        return () => unsub();
    }, [allStudents]);

    // ── Fetch Servants for authorized roles (General Admin & Stage Admins) ──
    const [allServants, setAllServants] = useState([]);
    useEffect(() => {
        if (!isGeneralAdmin && !isStageServant) {
            setAllServants([]);
            return;
        }
        const unsub = onSnapshot(collection(db, 'servants'), (snap) => {
            const list = snap.docs.map(d => {
                const data = d.data();
                const sanitizedName = typeof data.name === 'object' ? data.name?.name : data.name;
                return { id: d.id, ...data, name: sanitizedName || '' };
            });
            const approvedList = list.filter(
                s => s.isDeleted !== true && s.isActive !== false && s.status !== 'pending' && s.status !== 'rejected' && s.status !== 'deleted'
            );
            setAllServants(approvedList);
        }, (err) => {
            console.error("Error fetching servants in AiAssistantTab:", err);
        });
        return () => unsub();
    }, [isGeneralAdmin, isStageServant]);

    // ── Sync Coptic Knowledge Sources from Firestore in real-time ──
    const [copticSources, setCopticSources] = useState([]);
    useEffect(() => {
        const unsub = onSnapshot(collection(db, 'copticKnowledgeSources'), (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setCopticSources(list);
        }, (err) => {
            console.error("Error fetching coptic sources in AiAssistantTab:", err);
        });
        return () => unsub();
    }, []);

    const rawStudentsList = useMemo(() => {
        const base = (allStudents && allStudents.length > 0) ? allStudents : internalStudents;
        return base.filter(s => s.isDeleted !== true);
    }, [allStudents, internalStudents]);

    const isGeneralManager = isGeneralAdmin === true ||
                             servant?.isGeneralAdmin === true ||
                             normalizeArabic(servant?.role || '').includes('عام') ||
                             servant?.role === 'admin' ||
                             servant?.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1';

    const isStageManager = isStageServant === true ||
                           normalizeArabic(servant?.role || '').includes('مرحله');

    // Filter permitted students strictly by servant scope
    const permittedStudents = useMemo(() => {
        if (!rawStudentsList || rawStudentsList.length === 0) return [];
        if (isGeneralManager) {
            return rawStudentsList;
        }
        return filterStudentsForServant(rawStudentsList, servant, authorizedClasses);
    }, [rawStudentsList, servant, isGeneralManager, authorizedClasses]);

    // Filter permitted servants based on role (General Admin sees all, Stage Admin sees only their stage/classes, Class Servants see none)
    const permittedServants = useMemo(() => {
        if (!allServants || allServants.length === 0) return [];
        if (isGeneralManager) {
            return allServants;
        }
        if (isStageManager) {
            const myStages = Array.isArray(servant?.assignedStages) && servant.assignedStages.length > 0
                ? servant.assignedStages
                : [servant?.assignedStage || servant?.grade || ''].filter(Boolean);
            const normMyStages = myStages.map(normalizeArabic);
            const stageClasses = myStages.flatMap(st => STAGE_CLASS_MAP[st] || []).map(normalizeArabic);

            return allServants.filter(s => {
                const sStages = [
                    s.assignedStage,
                    s.grade,
                    ...(Array.isArray(s.assignedStages) ? s.assignedStages : [])
                ].filter(Boolean).map(normalizeArabic);
                if (sStages.some(stg => normMyStages.includes(stg))) return true;

                const sClasses = [
                    s.assignedClass,
                    s.assignment,
                    ...(Array.isArray(s.myClasses) ? s.myClasses : []),
                    ...(Array.isArray(s.managedClasses) ? s.managedClasses : [])
                ].filter(Boolean).map(normalizeArabic);
                return sClasses.some(cls => stageClasses.includes(cls));
            });
        }
        return [];
    }, [allServants, isGeneralManager, isStageManager, servant]);

    // Role display info
    const servantScopeLabel = useMemo(() => {
        if (isGeneralManager) {
            return 'الأمين العام (كامل مخدومي وخدام الخدمة)';
        }
        if (isStageManager) {
            const stages = Array.isArray(servant?.assignedStages) && servant.assignedStages.length > 0
                ? servant.assignedStages.join('، ')
                : (servant?.assignedStage || 'المرحلة المحددة');
            return `أمين مرحلة (${stages}) - مخدومين وخدام`;
        }
        const myCls = (Array.isArray(authorizedClasses) && authorizedClasses.length > 0)
            ? authorizedClasses.join('، ')
            : (servant?.assignedClass || (Array.isArray(servant?.myClasses) ? servant.myClasses.join('، ') : 'الفصل المخصص'));
        return `خادم فصل (${myCls})`;
    }, [servant, isGeneralManager, isStageManager, authorizedClasses]);

    const handleSendMessage = async (textToSend = null) => {
        const userPrompt = (textToSend || input).trim();
        if (!userPrompt || isLoading) return;

        const userMsg = {
            id: 'user_' + Date.now(),
            sender: 'user',
            text: userPrompt,
            timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
        };

        setMessages(prev => [...prev, userMsg]);
        if (!textToSend) setInput('');
        setIsLoading(true);

        try {
            const chatHistory = messages
                .filter(m => m.id !== 'welcome')
                .map(m => ({
                    role: m.sender === 'user' ? 'user' : 'model',
                    text: m.text
                }));

            const response = await askAiAssistant({
                prompt: userPrompt,
                students: permittedStudents,
                servants: permittedServants,
                servant,
                isGeneralAdmin: isGeneralManager,
                chatHistory,
                copticSources
            });

            const assistantMsg = {
                id: 'assistant_' + Date.now(),
                sender: 'assistant',
                text: response.text,
                timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
            };

            setMessages(prev => [...prev, assistantMsg]);
        } catch (err) {
            console.error('Error asking AI Assistant:', err);
            setMessages(prev => [...prev, {
                id: 'err_' + Date.now(),
                sender: 'assistant',
                isError: true,
                text: `⚠️ عذراً، حدث خطأ أثناء معالجة الطلب:\n${err.message || 'يرجى المحاولة مرة أخرى لاحقاً.'}`,
                timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
            }]);
        } finally {
            setIsLoading(false);
            setTimeout(() => inputRef.current?.focus(), 100);
        }
    };

    const handleClearChat = () => {
        if (!window.confirm('هل أنت متأكد من مسح محادثة المساعد وبدء شات جديد؟')) return;
        setMessages([{
            id: 'welcome',
            sender: 'assistant',
            text: `سلام ونعمة يا خادم المسيح 🌸\nأنا جاهز لاستقبال أي سؤال جديد حول المخدومين أو الخدمة!`,
            timestamp: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
        }]);
        sessionStorage.removeItem(chatStorageKey);
    };

    const handleCopy = (text, id) => {
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2000);
    };

    // Helper for bold, italic, code, and markdown links (auto-injects preceding draft text into WhatsApp links)
    const renderFormattedInline = (str, allLines = [], lineIndex = -1) => {
        if (!str) return '';
        const regex = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*.*?\*\*|`.*?`)/g;
        const parts = str.split(regex);
        return parts.map((part, idx) => {
            if (!part) return null;

            const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
            if (linkMatch) {
                const label = linkMatch[1];
                let url = linkMatch[2];
                const isWhatsApp = url.includes('wa.me') || url.includes('whatsapp.com');

                if (isWhatsApp) {
                    try {
                        const parsedUrl = new URL(url);
                        if (!parsedUrl.searchParams.get('text') && lineIndex > 0) {
                            const draft = extractPrecedingWhatsAppDraft(allLines, lineIndex);
                            if (draft) {
                                parsedUrl.searchParams.set('text', draft);
                                url = parsedUrl.toString();
                            }
                        }
                    } catch {
                        // keep original url if malformed
                    }

                    return (
                        <a
                            key={idx}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 mx-1 my-1 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 rounded-xl shadow-xs transition-all no-underline cursor-pointer border border-emerald-500/30"
                            title="فتح محادثة واتساب المباشرة مع نص الرسالة جاهزاً"
                        >
                            <MessageCircle size={14} />
                            <span>{label}</span>
                            <ExternalLink size={11} className="opacity-80" />
                        </a>
                    );
                }

                return (
                    <a
                        key={idx}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 dark:text-blue-400 underline font-bold hover:opacity-80 inline-flex items-center gap-1 mx-1"
                    >
                        <span>{label}</span>
                        <ExternalLink size={11} />
                    </a>
                );
            }

            if (part.startsWith('**') && part.endsWith('**')) {
                return <strong key={idx} className="font-black text-slate-900 dark:text-white">{part.slice(2, -2)}</strong>;
            }

            if (part.startsWith('`') && part.endsWith('`')) {
                return <code key={idx} className="px-1.5 py-0.5 bg-slate-200/80 dark:bg-slate-700 rounded text-blue-600 dark:text-blue-400 font-mono text-xs">{part.slice(1, -1)}</code>;
            }

            return part;
        });
    };

    // Render formatted markdown with embedded tables and Excel export buttons
    const renderMessageContent = (text, msgId) => {
        if (!text) return null;

        const lines = text.split('\n');
        const elements = [];
        let currentTableLines = [];
        let tableIndex = 0;

        const flushTable = () => {
            if (currentTableLines.length > 0) {
                const tableRaw = currentTableLines.join('\n');
                const parsedTables = parseMarkdownTables(tableRaw);

                if (parsedTables.length > 0) {
                    const tbl = parsedTables[0];
                    const tIndex = tableIndex++;
                    elements.push(
                        <div key={`tbl_${msgId}_${tIndex}`} className="my-4 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-md bg-white dark:bg-slate-900/90">
                            <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 dark:from-emerald-950/40 dark:via-slate-800 dark:to-emerald-950/40 border-b border-emerald-200 dark:border-slate-700/60">
                                <span className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                    <FileSpreadsheet size={16} />
                                    جدول البيانات ({tbl.rows.length} سجل)
                                </span>
                                <button
                                    onClick={() => exportAiTableToExcel(tbl, `كشف_مساعد_الخدمة_${tIndex + 1}`)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 rounded-xl shadow-xs transition-all cursor-pointer"
                                    title="تصدير هذا الجدول إلى ملف Excel"
                                >
                                    <Download size={14} />
                                    <span>تصدير إلى Excel</span>
                                </button>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-right text-xs sm:text-sm">
                                    <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                                        <tr>
                                            {tbl.headers.map((h, hIdx) => (
                                                <th key={hIdx} className="px-3.5 py-2.5 font-black whitespace-nowrap">
                                                    {h}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {tbl.rows.map((row, rIdx) => (
                                            <tr key={rIdx} className="hover:bg-blue-50/50 dark:hover:bg-slate-800/50 transition-colors">
                                                {row.map((cell, cIdx) => (
                                                    <td key={cIdx} className="px-3.5 py-2 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                                        {cell}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    );
                } else {
                    elements.push(
                        <pre key={`pre_${msgId}_${tableIndex++}`} className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto text-xs my-2">
                            {tableRaw}
                        </pre>
                    );
                }
                currentTableLines = [];
            }
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmed = line.trim();

            if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
                currentTableLines.push(line);
            } else {
                flushTable();

                if (!trimmed) {
                    elements.push(<div key={`sp_${i}`} className="h-2" />);
                    continue;
                }

                if (trimmed.startsWith('### ')) {
                    elements.push(<h3 key={`h3_${i}`} className="text-base font-black text-slate-900 dark:text-slate-100 mt-3 mb-1.5">{trimmed.replace(/^###\s+/, '')}</h3>);
                } else if (trimmed.startsWith('## ')) {
                    elements.push(<h2 key={`h2_${i}`} className="text-lg font-black text-slate-900 dark:text-slate-100 mt-4 mb-2">{trimmed.replace(/^##\s+/, '')}</h2>);
                } else if (trimmed.startsWith('# ')) {
                    elements.push(<h1 key={`h1_${i}`} className="text-xl font-black text-slate-900 dark:text-slate-100 mt-4 mb-2">{trimmed.replace(/^#\s+/, '')}</h1>);
                } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    elements.push(
                        <div key={`li_${i}`} className="flex items-start gap-2 my-1 text-slate-800 dark:text-slate-200">
                            <span className="text-blue-500 font-bold mt-0.5">•</span>
                            <span>{renderFormattedInline(trimmed.replace(/^[-*]\s+/, ''), lines, i)}</span>
                        </div>
                    );
                } else {
                    elements.push(
                        <p key={`p_${i}`} className="leading-relaxed text-slate-800 dark:text-slate-200 my-1">
                            {renderFormattedInline(line, lines, i)}
                        </p>
                    );
                }
            }
        }
        flushTable();

        return elements;
    };

    return (
        <div className="flex flex-col h-[calc(100vh-140px)] min-h-[580px] bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200 dark:border-slate-800/80 shadow-xl overflow-hidden" dir="rtl">
            {/* Assistant Header & Scope Bar */}
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-l from-indigo-50/70 via-blue-50/40 to-white dark:from-indigo-950/40 dark:via-slate-800 dark:to-[#1e293b] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 text-white flex items-center justify-center shadow-md">
                        <Sparkles size={22} className="animate-pulse" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-lg font-black text-slate-900 dark:text-slate-100">
                                مساعد الخدمة الذكي (Copilot)
                            </h2>
                            <span className="px-2.5 py-0.5 text-[11px] font-black rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                Gemini 2.5 Flash
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-0.5 flex items-center gap-1.5">
                            <Users size={13} className="text-indigo-500" />
                            <span>نطاق البحث: {servantScopeLabel}</span>
                            <span className="text-slate-300 dark:text-slate-600">•</span>
                            <span className="text-indigo-600 dark:text-indigo-400">({permittedStudents.length} مخدوم متاح)</span>
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={handleClearChat}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-black text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 bg-slate-100 hover:bg-red-50 dark:bg-slate-800 dark:hover:bg-red-950/40 rounded-xl transition-all cursor-pointer"
                        title="مسح سجل الشات الحالي"
                    >
                        <Trash2 size={14} />
                        <span>شات جديد</span>
                    </button>
                </div>
            </div>

            {/* Chat Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 scrollbar-thin">
                {messages.map((msg) => (
                    <div
                        key={msg.id}
                        className={`flex gap-3 max-w-4xl ${msg.sender === 'user' ? 'mr-auto flex-row-reverse' : 'ml-auto'}`}
                    >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-white shadow-xs ${
                            msg.sender === 'user'
                                ? 'bg-gradient-to-tr from-blue-600 to-indigo-600'
                                : msg.isError
                                    ? 'bg-rose-600'
                                    : 'bg-gradient-to-tr from-indigo-600 to-teal-500'
                        }`}>
                            {msg.sender === 'user' ? <User size={18} /> : <Bot size={18} />}
                        </div>

                        <div className={`flex flex-col flex-1 min-w-0 ${msg.sender === 'user' ? 'items-start' : 'items-stretch'}`}>
                            <div className={`p-4 sm:p-5 rounded-3xl shadow-sm text-sm leading-relaxed transition-all ${
                                msg.sender === 'user'
                                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-tr-xs font-semibold'
                                    : msg.isError
                                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-900 rounded-tl-xs'
                                        : 'bg-slate-50 dark:bg-slate-800/85 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/70 rounded-tl-xs'
                            }`}>
                                {renderMessageContent(msg.text, msg.id)}
                            </div>

                            <div className="flex items-center gap-2 px-2 mt-1 text-[11px] text-slate-400">
                                <span>{msg.timestamp}</span>
                                <button
                                    onClick={() => handleCopy(msg.text, msg.id)}
                                    className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer flex items-center gap-1"
                                    title="نسخ نص الرسالة"
                                >
                                    {copiedId === msg.id ? (
                                        <>
                                            <Check size={12} className="text-emerald-500" />
                                            <span className="text-emerald-500">تم النسخ</span>
                                        </>
                                    ) : (
                                        <>
                                            <Copy size={12} />
                                            <span>نسخ</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                ))}

                {isLoading && (
                    <div className="flex gap-3 max-w-2xl ml-auto animate-pulse">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                            <Bot size={18} />
                        </div>
                        <div className="p-4 bg-slate-50 dark:bg-slate-800/85 rounded-3xl rounded-tl-xs border border-slate-200/80 dark:border-slate-700/70 flex items-center gap-2.5">
                            <div className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce [animation-delay:-0.3s]" />
                            <div className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce [animation-delay:-0.15s]" />
                            <div className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce" />
                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 mr-2">
                                المساعد يقوم بفحص البيانات وصياغة الرد...
                            </span>
                        </div>
                    </div>
                )}

                <div ref={messagesEndRef} />
            </div>

            {/* Message Input Box */}
            <div className="p-3 sm:p-4 bg-white dark:bg-[#1e293b] border-t border-slate-200 dark:border-slate-800">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleSendMessage();
                    }}
                    className="flex items-center gap-2"
                >
                    <input
                        ref={inputRef}
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="اكتب سؤالك هنا (مثال: مين غاب آخر جمعة في فصلي؟ أو طلعلي أعياد ميلاد الشهر ده)..."
                        disabled={isLoading}
                        className="flex-1 px-4 py-3.5 bg-slate-50 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 rounded-2xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-sm font-medium transition-all"
                    />
                    <button
                        type="submit"
                        disabled={!input.trim() || isLoading}
                        className="p-3.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-2xl shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center flex-shrink-0"
                        title="إرسال"
                    >
                        <Send size={18} />
                    </button>
                </form>
            </div>
        </div>
    );
}
