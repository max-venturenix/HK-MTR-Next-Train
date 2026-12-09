// Each setting owns one writer so reopening Settings waits for outstanding edits.
export function latestPreferenceWriter<T>(persist: (value: T) => Promise<void>) {
    let latest = 0;
    let settled = Promise.resolve();

    function save(value: T) {
        const revision = ++latest;
        const write = settled.then(async () => {
            if (revision !== latest) return;
            try {
                await persist(value);
            } catch (error) {
                if (revision === latest) throw error;
            }
        });
        // A failed save is reported to its caller and must not block the next save.
        settled = write.catch(() => {});
        return write;
    }

    return {save, whenSettled: () => settled};
}
