// One phone in a thread of its own: waits for the start signal, then sends its
// requests one after another. Used by test/same-moment.test.js.
const { parentPort, workerData } = require('worker_threads');
const { makeWorld } = require('./fake-google');
const world = makeWorld({ memory: workerData.memory });
const start = new Int32Array(workerData.start);
parentPort.postMessage('ready');
Atomics.wait(start, 0, 0);
parentPort.postMessage(workerData.requests.map((r) => world.api(r)));
