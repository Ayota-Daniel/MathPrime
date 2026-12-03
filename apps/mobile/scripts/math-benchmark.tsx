// R4.7A: separate, storage-free Android entry point for the math engine benchmark.
// Never use this as the production entry; see docs/R4.7A-mathematical-engine-expansion.md.
import { useEffect, useState } from "react";
import { ScrollView, Text } from "react-native";
import { registerRootComponent } from "expo";
import { runMathBenchmark } from "@shortest/engine/math/benchmark";
import { runIndependentBenchmark } from "@shortest/engine/math/review-benchmark";

// Hermes provides this timer; the native TypeScript config intentionally excludes DOM types.
declare const performance: { now(): number };
declare const HermesInternal: { getInstrumentedStats?: () => Record<string, number> } | undefined;

function heap() {
  const s = typeof HermesInternal === "object" ? HermesInternal?.getInstrumentedStats?.() : undefined;
  return s ? { heapSize: s.js_heapSize, allocatedBytes: s.js_allocatedBytes, peakAllocatedBytes: s.js_peakAllocatedBytes } : null;
}

function Benchmark() {
  const [result, setResult] = useState("Mesure Android R4.7A en cours…");
  useEffect(() => {
    const handle = setTimeout(() => {
      try {
        const before = heap();
        const started = performance.now();
        const workload = runMathBenchmark(() => performance.now(), {
          repeats: 3, bounds: [6, 8, 10], population: 60, populationBounds: [6, 8, 10], generationSteps: 40, legacyMaxStates: 5_000_000,
        });
        const afterBaseline = heap();
        const independent = runIndependentBenchmark(() => performance.now());
        const report = JSON.stringify({
          runtime: "Android Hermes, release, x86_64 emulator", totalMs: performance.now() - started, heapBefore: before, heapAfterBaseline: afterBaseline, heapAfter: heap(), independent, ...workload,
        });
        // Logcat truncates long lines: emit the report in numbered chunks.
        for (let i = 0; i * 3000 < report.length; i++) console.info(`MATH_BENCHMARK ${i} ${report.slice(i * 3000, (i + 1) * 3000)}`);
        console.info("MATH_BENCHMARK_DONE");
        setResult(report.slice(0, 4000));
      } catch (error) {
        console.info(`MATH_BENCHMARK_ERROR ${String(error)}`);
        setResult(String(error));
      }
    }, 500);
    return () => clearTimeout(handle);
  }, []);
  return (
    <ScrollView contentContainerStyle={{ padding: 24 }}>
      <Text selectable>{result}</Text>
    </ScrollView>
  );
}
registerRootComponent(Benchmark);
