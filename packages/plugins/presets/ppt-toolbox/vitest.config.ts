import { defineConfig } from "vitest/config";

export default defineConfig({
	esbuild: { jsx: "automatic" },
	resolve: {
		// 面板用宿主组件；宿主那一侧自带一份 React 解析路径，不一起去重会拿到第二个实例。
		dedupe: ["react", "react-dom"],
	},
	ssr: { resolve: { mainFields: ["module", "main"] } },
	test: {
		environment: "jsdom",
		include: ["test/**/*.test.{ts,tsx}"],
	},
});
