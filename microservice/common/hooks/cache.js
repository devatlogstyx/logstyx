//@ts-check

const updateCache = async (key, id, model, createCacheFunc, logger, ttl) => {
    let data = await model.findById(id)
    if (!data) {
        return null
    }

    await createCacheFunc({
        key,
        id,
        data,
        ttl
    }).catch((e) => logger?.error?.(e))

    return data

}

const getCache = async (key, id, model, readCacheFunc, createCacheFunc, logger, ttl) => {
    let res = await readCacheFunc({ key, id });
    if (res) {
        return res;
    }

    return updateCache(key, id, model, createCacheFunc, logger, ttl);

}

const useCache = ({
    ReadCache,
    CreateCache,
    Log
}) => {
    return {
        updateCache: (key, id, model) => {
            return updateCache(key, id, model, CreateCache, Log)
        },
        getCache: (key, id, model, ttl = 5 * 60) => {
            return getCache(key, id, model, ReadCache, CreateCache, Log, ttl)
        }
    }
}

module.exports = {
    useCache
}