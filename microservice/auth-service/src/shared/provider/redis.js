//@ts-check

const Redis = require("ioredis");
const { useRedisCache } = require("common/hooks");

module.exports = useRedisCache({ Redis });
