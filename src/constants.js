export const STAGE_CLASSES = Object.freeze({
    'ابتدائي': Object.freeze([
        'حضانة/ملائكة', 'أولى ابتدائى', 'ثانية ابتدائى', 'ثالثة ابتدائى',
        'رابعة ابتدائى', 'خامسة ابتدائى', 'سادسة ابتدائي'
    ]),
    'اعدادي': Object.freeze([
        'اولي اعدادي', 'تانيه اعدادي', 'تالته اعدادي'
    ]),
    'ثانوي': Object.freeze([
        'اولي ثانوي', 'تانيه ثانوي', 'تالته ثانوي'
    ])
});

export const STAGE_CLASS_MAP = STAGE_CLASSES;
export const ALL_STAGES = Object.freeze(Object.keys(STAGE_CLASSES));
export const ALL_CLASSES = Object.freeze(Object.values(STAGE_CLASSES).flat());
