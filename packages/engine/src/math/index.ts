/** R4.7A mathematical engine. Experimental: production Rogue still uses `rogue-v1/math`. */
export * from "./grammar";
export * from "./constraints";
export { compileConstraints } from "./automaton";
export type { CompileResult, CompiledConstraints } from "./automaton";
export * from "./solver";
export * from "./analysis";
export * from "./generation";
export * from "./legacy";
export * from "./experimental";
