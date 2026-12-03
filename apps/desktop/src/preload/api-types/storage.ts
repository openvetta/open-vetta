import type { StorageCleanResult, StorageScan } from "../../shared/storage.js";

export type { StorageCandidate, StorageCleanResult, StorageScan } from "../../shared/storage.js";

export interface DesktopStorageApi {
	/** 完整扫描 Vetta 数据目录，通常需要数秒到十几秒。 */
	scan(): Promise<StorageScan>;
	/** 最近一次仍然有效的扫描；没有时为 null。 */
	getLastScan(): Promise<StorageScan | null>;
	/** 设置页清理：主进程只接受无需判断即可清理的条目。 */
	clean(ids: string[]): Promise<StorageCleanResult>;
}
