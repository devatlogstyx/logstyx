const { useRedisCache, useCache } = require("../hooks");
const { useCryptoEnv, sealSecret } = require("./helper/crypto-env");

useCryptoEnv();

// stands in for ioredis: records how it was constructed and keeps values in memory
const fakeRedis = () => {
    const calls = [];
    const store = new Map();
    class Client {
        constructor(...args) {
            calls.push({ cluster: this instanceof Cluster, args });
            this.set = jest.fn(async (k, v) => { store.set(k, v); return "OK"; });
            this.get = jest.fn(async (k) => store.get(k) ?? null);
            this.del = jest.fn(async (k) => (store.delete(k) ? 1 : 0));
            Client.last = this;
        }
        on() { return this; }
    }
    class Cluster extends Client { }
    Client.Cluster = Cluster;
    return { Redis: Client, calls };
};

beforeEach(() => {
    delete process.env.ENC_REDIS_URL;
    delete process.env.REDIS_CLUSTER;
    process.env.REDIS_URL = "redis://localhost:6379";
    jest.spyOn(console, "error").mockImplementation(() => { });
});

afterEach(() => {
    delete process.env.REDIS_URL;
    jest.restoreAllMocks();
});

describe("connection", () => {
    it("refuses to start without a redis url", () => {
        process.env.REDIS_URL = "";
        expect(() => useRedisCache({ Redis: fakeRedis().Redis })).toThrow("Redis is required");
    });

    it("prefers the encrypted url", () => {
        process.env.ENC_REDIS_URL = sealSecret("rediss://:secret@example.net:6380");
        const { Redis, calls } = fakeRedis();
        useRedisCache({ Redis });
        expect(calls[0].args[0]).toMatchObject({ host: "example.net", port: 6380, password: "secret", tls: {} });
    });

    it("accepts a bare host", () => {
        process.env.REDIS_URL = "example.net";
        const { Redis, calls } = fakeRedis();
        useRedisCache({ Redis });
        expect(calls[0].args[0]).toMatchObject({ host: "example.net", port: 6379, tls: undefined });
    });

    it("uses cluster mode when asked to", () => {
        process.env.REDIS_CLUSTER = "true";
        const { Redis, calls } = fakeRedis();
        useRedisCache({ Redis });
        expect(calls[0].cluster).toBe(true);
    });

    it("never stops reconnecting", () => {
        const { Redis, calls } = fakeRedis();
        useRedisCache({ Redis });
        expect(calls[0].args[0].retryStrategy(1000)).toBe(2000);
    });
});

describe("cache", () => {
    it("round-trips a value and removes it", async () => {
        const cache = useRedisCache({ Redis: fakeRedis().Redis });
        await expect(cache.createCache({ key: "USER", id: "1", data: { a: 1 } })).resolves.toBe(true);
        await expect(cache.readCache({ key: "USER", id: "1" })).resolves.toEqual({ a: 1 });
        await expect(cache.removeCache({ key: "USER", id: "1" })).resolves.toBe(true);
        await expect(cache.readCache({ key: "USER", id: "1" })).resolves.toBeNull();
    });

    it("expires after five minutes by default, after ttl when given, never when null", async () => {
        const { Redis } = fakeRedis();
        const { createCache } = useRedisCache({ Redis });
        await createCache({ key: "K", id: "1", data: 1 });
        await createCache({ key: "K", id: "1", data: 1, ttl: 60 });
        await createCache({ key: "K", id: "1", data: 1, ttl: null });
        expect(Redis.last.set.mock.calls).toEqual([
            ["K-1", "1", "EX", 300],
            ["K-1", "1", "EX", 60],
            ["K-1", "1"],
        ]);
    });

    it("does not reject when redis fails", async () => {
        const { Redis } = fakeRedis();
        const cache = useRedisCache({ Redis });
        for (const method of ["set", "get", "del"]) {
            Redis.last[method].mockRejectedValue(new Error("down"));
        }
        await expect(cache.createCache({ key: "K", id: "1", data: 1 })).resolves.toBe(false);
        await expect(cache.readCache({ key: "K", id: "1" })).resolves.toBeNull();
        await expect(cache.removeCache({ key: "K", id: "1" })).resolves.toBe(false);
    });

    it("lets useCache load from the model once, then from redis", async () => {
        const { createCache, readCache } = useRedisCache({ Redis: fakeRedis().Redis });
        const { getCache } = useCache({ ReadCache: readCache, CreateCache: createCache, Log: console });
        const model = { findById: jest.fn(async (id) => ({ id, name: "Ada" })) };

        await getCache("USER", "1", model);
        await expect(getCache("USER", "1", model)).resolves.toEqual({ id: "1", name: "Ada" });
        expect(model.findById).toHaveBeenCalledTimes(1);
    });
});
