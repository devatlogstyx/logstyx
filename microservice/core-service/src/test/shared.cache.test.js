const mockStore = new Map();

jest.mock("../shared/provider/redis", () => ({
    createCache: jest.fn(async ({ key, id, data }) => { mockStore.set(`${key}-${id}`, data); return true; }),
    readCache: jest.fn(async ({ key, id }) => mockStore.get(`${key}-${id}`) ?? null),
}));
jest.mock("../shared/logger", () => ({ logger: { error: jest.fn() } }));
jest.mock("../internal/model", () => ({ Projects: { distinct: jest.fn() } }));

const { Projects } = require("../internal/model");
const { createCache } = require("../shared/provider/redis");
const { getAllowedOriginFromCache, updateAllowedOriginCache } = require("../shared/cache");

beforeEach(() => {
    mockStore.clear();
    jest.clearAllMocks();
    Projects.distinct.mockResolvedValue(["https://a.example.com", "", null]);
});

describe("allowed origins", () => {
    it("queries the projects once, then reads from the cache", async () => {
        await expect(getAllowedOriginFromCache()).resolves.toEqual(["https://a.example.com"]);
        await expect(getAllowedOriginFromCache()).resolves.toEqual(["https://a.example.com"]);
        expect(Projects.distinct).toHaveBeenCalledTimes(1);
    });

    it("serves the new list after a refresh", async () => {
        await getAllowedOriginFromCache();
        Projects.distinct.mockResolvedValue(["https://b.example.com"]);
        await updateAllowedOriginCache();
        await expect(getAllowedOriginFromCache()).resolves.toEqual(["https://b.example.com"]);
    });

    it("expires, so a lost refresh cannot keep an old origin allowed", async () => {
        await updateAllowedOriginCache();
        expect(createCache.mock.calls[0][0].ttl).toBeGreaterThan(0);
    });
});
