import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts"],
	outDir: "lib",
	format: ["cjs", "esm"],
	dts: true,
	sourcemap: true,
	clean: true,
	target: "es2016",
	// easy-event-emitter and data-reviver stay dependencies, not bundled into the package
	external: ["easy-event-emitter", "data-reviver"]
});
