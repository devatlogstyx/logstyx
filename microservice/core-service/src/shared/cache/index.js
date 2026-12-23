//@ts-check

const { PROJECT_CACHE_KEY, PROBE_CACHE_KEY, WIDGET_DATA_CACHE_KEY, WIDGET_CACHE_KEY, REPORT_CACHE_KEY, ALLOWED_ORIGIN_CACHE_KEY, BUCKET_CACHE_KEY } = require("common/constant")

const { createCache, readCache } = require("../provider/redis")
const { useCache } = require("common/hooks")

const { logger: Log } = require("../logger")
const { Buckets, Projects, Probes, Reports, Widgets } = require("../../internal/model")

const { updateCache, getCache } = useCache({
    ReadCache: readCache,
    CreateCache: createCache,
    Log
})

const updateBucketCache = async (id) => updateCache(BUCKET_CACHE_KEY, id, Buckets)
const getBucketFromCache = async (id) => getCache(BUCKET_CACHE_KEY, id, Buckets)

const updateProjectCache = async (id) => updateCache(PROJECT_CACHE_KEY, id, Projects)
const getProjectFromCache = async (id) => getCache(PROJECT_CACHE_KEY, id, Projects)

const updateProbeCache = async (id) => updateCache(PROBE_CACHE_KEY, id, Probes)
const getProbeFromCache = async (id) => getCache(PROBE_CACHE_KEY, id, Probes)


const updateWidgetCache = async (id) => updateCache(WIDGET_CACHE_KEY, id, Widgets)
const getWidgetFromCache = async (id) => getCache(WIDGET_CACHE_KEY, id, Widgets, null)


const updateReportCache = async (id) => updateCache(REPORT_CACHE_KEY, id, Reports)
const getReportFromCache = async (id) => getCache(REPORT_CACHE_KEY, id, Reports)


/**
 * 
 * @param {*} id 
 * @param {*} data 
 * @returns 
 */
const updateWidgetDataCache = async (id, data) => {
    await createCache({
        id,
        key: WIDGET_DATA_CACHE_KEY,
        data,
        ttl: 60 // 1 minute
    })

    return data
}

const getWidgetDataCache = async (id) => {
    let res = await readCache({ key: WIDGET_DATA_CACHE_KEY, id });
    if (res) {
        return res;
    }

    return null
}

const updateAllowedOriginCache = async () => {
    const list = await Projects.distinct("settings.allowedOrigin", {});
    const origin = (list || []).filter(item => typeof item === 'string' && item.length > 0);

    await createCache({
        id: "cache",
        key: ALLOWED_ORIGIN_CACHE_KEY,
        data: origin,
        ttl: 5 * 60 // refreshed on every project change; the expiry covers a refresh that was lost
    })

    return origin
}

const getAllowedOriginFromCache = async () => {
    let res = await readCache({ key: ALLOWED_ORIGIN_CACHE_KEY, id: "cache" });
    if (res) {
        return res;
    }

    return updateAllowedOriginCache()
}

module.exports = {
    updateBucketCache,
    getBucketFromCache,

    updateProjectCache,
    getProjectFromCache,

    updateProbeCache,
    getProbeFromCache,

    updateWidgetCache,
    getWidgetFromCache,

    updateReportCache,
    getReportFromCache,

    updateWidgetDataCache,
    getWidgetDataCache,

    updateAllowedOriginCache,
    getAllowedOriginFromCache,
}