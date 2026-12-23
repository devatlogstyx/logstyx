//@ts-check
const {
    SUBMIT_MESSAGE_QUEUE_AGENDA_JOB,
    SUBMIT_MESSAGE_FANOUT_AGENDA_JOB
} = require("common/constant")
const {
    submitIntoQueue,
    submitIntoFanout
} = require("./../../shared/provider/mq-producer")


const { logger } = require("../../shared/logger");
const { decryptSecret } = require("common/function");


const MONGO_DB_SERVER = decryptSecret(process?.env?.ENC_MONGODB_HOST)
    || process.env.MONGODB_HOST
    || 'mongodb://mongodb:27017'

// Start Agenda (agenda v6 and its MongoDB backend are ESM-only, so load them with import())
const agendaReady = (async () => {
    const { Agenda } = await import("agenda");
    const { MongoBackend } = await import("@agendajs/mongo-backend");

    const agenda = new Agenda({
        backend: new MongoBackend({
            address: `${MONGO_DB_SERVER}/UtilityService`,
            collection: "agendajobs"
        })
    });

    // Define the job processor with concurrency limits (v6: processor before options)
    agenda.define(
        SUBMIT_MESSAGE_QUEUE_AGENDA_JOB,
        async (job) => {
            const { queue, payload } = job.attrs.data;
            const submitMessage = submitIntoQueue(queue);
            try {
                await submitMessage(payload);
            } catch (err) {
                logger.error(err)
            }
        },
        { concurrency: 5, lockLimit: 10 }
    );

    agenda.define(
        SUBMIT_MESSAGE_FANOUT_AGENDA_JOB,
        async (job) => {
            const { queue, payload } = job.attrs.data;
            const submitMessage = submitIntoFanout(queue);
            try {
                await submitMessage(payload);
            } catch (err) {
                logger.error(err)
            }
        },
        { concurrency: 5, lockLimit: 10 }
    );

    await agenda.start();
    console.log("Agenda started and job defined.");
    return agenda;
})();

/**
 * agenda v6 cancel() takes { name, data, id, ... } instead of a raw MongoDB query,
 * so fold v5-style "data.x" keys into `data`.
 * @param {any} params
 */
const toCancelOptions = (params) => {
    const options = {};
    for (const [key, value] of Object.entries(params || {})) {
        if (key.startsWith("data.")) {
            options.data = { ...options.data, [key.slice(5)]: value };
        } else {
            options[key === "_id" ? "id" : key] = value;
        }
    }
    return options;
};

// Create job
/**
 * @param {{ scheduledAt: string | Date, name: string, params: any }} job
 */
exports.createAgendaJob = async ({ scheduledAt, name, params }) => {
    const agenda = await agendaReady;
    const date = new Date(scheduledAt);
    if (isNaN(date.getTime())) {
        throw new Error(`Invalid scheduledAt: ${scheduledAt}`);
    }

    if (params?.uniqueId) {
        await agenda.cancel({
            name,
            data: { uniqueId: params?.uniqueId }
        });
    }

    return await agenda.schedule(date, name, params);
};

// Cancel job
/**
 * @param {any} params
 */
exports.cancelAgendaJob = async (params) => {
    const agenda = await agendaReady;
    return await agenda.cancel(toCancelOptions(params));
};