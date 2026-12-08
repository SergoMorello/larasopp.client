import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts"],
	outDir: "lib",
	format: ["cjs", "esm"],
	dts: true,
	sourcemap: true,
	clean: true,
	target: "es2016",
	// easy-event-emitter stays a dependency, not bundled into the package
	external: ["easy-event-emitter"]
});
