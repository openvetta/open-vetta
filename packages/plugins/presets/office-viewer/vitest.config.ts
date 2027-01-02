import { defineConfig } from "vitest/config";

export default defineConfig({
	esbuild: { jsx: "automatic" },
	resolve: { dedupe: ["react", "react-dom"] },
	test: {
		environment: "node",
		// web 转换会去掉 new URL("./cmaps/", import.meta.url) 末尾的斜杠，与真实构建产物不一致。
		testTransformMode: { ssr: ["**/*"] },
		include: ["test/**/*.test.{ts,tsx}"],
	},
});
