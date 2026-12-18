// R4.7B-R: one 1.5 s stall (GC pause, preemption) seen by the clock after STALL_AT reads.
const original = performance.now.bind(performance);
let reads = 0, offset = 0;
const at = Number(process.env.STALL_AT ?? 700);
performance.now = () => { if (++reads === at) offset += 1500; return original() + offset; };
