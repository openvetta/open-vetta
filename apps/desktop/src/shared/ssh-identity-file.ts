/**
 * 私钥文件选择器的过滤扩展名，主进程与渲染进程共用这一份。
 *
 * 只作为选择器的初始过滤：用户常把密钥起成任意名字（`id_ed25519`、`my-key`），
 * 所以界面必须同时提供「所有文件」一档，不能把它当校验条件。
 */
export const IDENTITY_FILE_EXTENSIONS: readonly string[] = ["pem", "key", "ppk"];

/**
 * 私钥路径入库前的唯一处理：去掉首尾空白。
 *
 * 刻意**不**在这里剥引号、展开 `~` 或 `%USERPROFILE%`：那些规则由
 * `@vetta/ssh-transport` 的 `expandIdentityPath` 独占，检查与 `ssh -i` 都走它。
 * 渲染层再剥一次会让 `"'x'"` 这类嵌套写法在检查与连接之间指向不同文件。
 */
export function normalizeIdentityFilePath(raw: string): string {
	return raw.trim();
}
