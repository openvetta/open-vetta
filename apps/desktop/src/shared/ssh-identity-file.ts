/**
 * 私钥文件选择器的过滤扩展名，主进程与渲染进程共用这一份。
 *
 * 只作为选择器的初始过滤：用户常把密钥起成任意名字（`id_ed25519`、`my-key`），
 * 所以界面必须同时提供「所有文件」一档，不能把它当校验条件。
 */
export const IDENTITY_FILE_EXTENSIONS: readonly string[] = ["pem", "key", "ppk"];

/**
 * 剥掉整串包裹的成对引号。粘贴路径时常见，引号本身不该是文件名的一部分。
 *
 * 只处理首尾同一对引号，不动路径内部的任何字符：空格、Unicode 与 shell 元字符
 * 都原样保留，因为这个值最终是 `ssh -i` 的单个 argv 参数，不经 shell 解释。
 */
export function stripMatchingQuotes(value: string): string {
	if (value.length < 2) return value;
	const first = value[0];
	if ((first === '"' || first === "'") && value[value.length - 1] === first) {
		return value.slice(1, -1);
	}
	return value;
}

/**
 * 私钥路径的唯一归一化：去首尾空白，剥掉成对引号。
 *
 * 检查与保存都必须用它，否则会出现「检查通过、`ssh -i` 拿到带引号的路径」这种
 * 自相矛盾的反馈。
 */
export function normalizeIdentityFilePath(raw: string): string {
	return stripMatchingQuotes(raw.trim());
}
