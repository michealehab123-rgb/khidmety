import { db, query, collection, where, getDocs, doc, runTransaction, increment } from '../firebase';

const CLEANUP_COOLDOWN_MS = 30 * 1000;
let isCleaningUp = false;
let lastCleanupAt = 0;

/**
 * Sweeps the 'carts' collection for items older than 60 minutes,
 * returns them to stock atomically per cart item, and deletes the cart records.
 */
export const cleanupExpiredCarts = async () => {
    if (isCleaningUp || (Date.now() - lastCleanupAt < CLEANUP_COOLDOWN_MS)) {
        return;
    }

    isCleaningUp = true;
    try {
        const sixtyMinutesAgo = new Date(Date.now() - 60 * 60 * 1000);

        // Query all cart items added more than 60 minutes ago
        const q = query(
            collection(db, 'carts'),
            where('addedAt', '<', sixtyMinutesAgo)
        );

        const snapshot = await getDocs(q);
        if (snapshot.empty) return;

        console.log(`Cleaning up ${snapshot.size} expired cart items...`);

        for (const cartDoc of snapshot.docs) {
            try {
                await runTransaction(db, async (transaction) => {
                    const freshCartSnap = await transaction.get(cartDoc.ref);
                    if (!freshCartSnap.exists()) return;

                    const freshData = freshCartSnap.data();
                    const addedMs = freshData.addedAt?.toMillis
                        ? freshData.addedAt.toMillis()
                        : new Date(freshData.addedAt).getTime();

                    if (Number.isFinite(addedMs) && addedMs >= sixtyMinutesAgo.getTime()) {
                        return;
                    }

                    const qty = Number(freshData.quantity) || 0;
                    if (freshData.productId && qty > 0) {
                        const productRef = doc(db, 'products', freshData.productId);
                        const productSnap = await transaction.get(productRef);
                        if (productSnap.exists()) {
                            transaction.update(productRef, {
                                stock: increment(qty)
                            });
                        }
                    }

                    transaction.delete(cartDoc.ref);
                });
            } catch (itemErr) {
                console.error(`Error cleaning cart item ${cartDoc.id}:`, itemErr);
            }
        }

        console.log('Expired carts cleaned successfully.');
    } catch (error) {
        console.error('Error during cart cleanup:', error);
    } finally {
        lastCleanupAt = Date.now();
        isCleaningUp = false;
    }
};
