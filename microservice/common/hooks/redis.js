//@ts-check

const { decryptSecret } = require("../function");

const DEFAULT_TTL = 5 * 60;

const makeKey = (key, id) => `${key}-${id}`;

const getRedisUrl = () => {
    const raw = (process.env.ENC_REDIS_URL && decryptSecret(process.env.ENC_REDIS_URL))
        || process.env.REDIS_URL;

    if (!raw) {
        throw new Error("Redis is required: set ENC_REDIS_URL or REDIS_URL");
    }

    return new URL(raw.includes("://") ? raw : `redis://${raw}`);
};

const connect = (Redis) => {
    const url = getRedisUrl();
    const host = url.hostname;
    const port = parseInt(url.port) || 6379;

    const isCluster = host.includes("clustercfg") || process.env.REDIS_CLUSTER === "true";

    const options = {
        password: url.password || undefined,
        tls: url.protocol === "rediss:" ? {} : undefined,
        enableReadyCheck: true,
        // a cache that does not answer must not hold up the request; the caller falls back to the database
        commandTimeout: 1000,
    };

    // keep reconnecting: giving up would leave the service without a cache until it is restarted
    const retryStrategy = (times) => Math.min(times * 100, 2000);

    const redis = isCluster
        ? new Redis.Cluster([{ host, port }], {
            dnsLookup: (address, callback) => callback(null, address),
            redisOptions: options,
            clusterRetryStrategy: retryStrategy,
        })
        : new Redis({ ...options, host, port, retryStrategy, maxRetriesPerRequest: 3 });

    redis.on("ready", () => console.log(`Connected to Redis at ${host}:${port}`));
    redis.on("error", (err) => console.error("Redis error:", err?.message));

    return redis;
};

/**
 * Cache on top of Redis. A failing Redis never rejects: reads miss, writes and removals resolve to false.
 *
 * @param {{ Redis: any }} options `Redis` is the ioredis class
 */
const useRedisCache = ({ Redis }) => {
    const redis = connect(Redis);

    return {
        /**
         * @param {{ key: string, id: string, data: any, ttl?: number|null }} params ttl in seconds, null = no expiry
         * @returns {Promise<boolean>}
         */
        createCache: async ({ key, id, data, ttl = DEFAULT_TTL }) => {
            try {
                const value = JSON.stringify(data);
                const result = ttl
                    ? await redis.set(makeKey(key, id), value, "EX", ttl)
                    : await redis.set(makeKey(key, id), value);
                return result === "OK";
            } catch (err) {
                console.error(`Failed to create cache for ${makeKey(key, id)}:`, err?.message);
                return false;
            }
        },

        /**
         * @param {{ key: string, id: string }} params
         * @returns {Promise<any|null>}
         */
        readCache: async ({ key, id }) => {
            try {
                const raw = await redis.get(makeKey(key, id));
                return raw ? JSON.parse(raw) : null;
            } catch (err) {
                console.error(`Failed to read cache for ${makeKey(key, id)}:`, err?.message);
                return null;
            }
        },

        /**
         * @param {{ key: string, id: string }} params
         * @returns {Promise<boolean>} true if the key existed
         */
        removeCache: async ({ key, id }) => {
            try {
                return (await redis.del(makeKey(key, id))) > 0;
            } catch (err) {
                console.error(`Failed to remove cache for ${makeKey(key, id)}:`, err?.message);
                return false;
            }
        },
    };
};

module.exports = { useRedisCache };
