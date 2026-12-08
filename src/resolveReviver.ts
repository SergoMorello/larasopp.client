import { Reviver, isReviverLike } from "data-reviver";
import type { ReviverLike } from "data-reviver";
import type { IConfig } from "./types";

type TCacheEntry = {
	reviver: IConfig['reviver'];
	dataReviver: IConfig['dataReviver'];
	deep: boolean;
	instance: ReviverLike;
};

const cache = new WeakMap<IConfig, TCacheEntry>();

const createReviver = (config: IConfig): ReviverLike => {
	if (typeof config.reviver === 'function') {
		return new Reviver({ native: config.reviver });
	}

	return new Reviver({
		rules: config.dataReviver,
		deep: !!config.reviverDepth
	});
};

/**
 * The reviver for a config:
 * - a Reviver instance (any ReviverLike) in `reviver` is used as is;
 * - a function in `reviver` is a standard JSON.parse reviver, and `dataReviver` is ignored;
 * - otherwise it is built from `dataReviver` and `reviverDepth`.
 * The instance is reused until those fields change; `reviverCache: false` builds it for every message.
 */
export const resolveReviver = (config: IConfig): ReviverLike => {
	if (isReviverLike(config.reviver)) {
		return config.reviver;
	}

	if (config.reviverCache === false) {
		cache.delete(config);
		return createReviver(config);
	}

	const deep = !!config.reviverDepth;
	const cached = cache.get(config);

	if (
		cached &&
		cached.reviver === config.reviver &&
		cached.dataReviver === config.dataReviver &&
		cached.deep === deep
	) {
		return cached.instance;
	}

	const instance = createReviver(config);

	cache.set(config, {
		reviver: config.reviver,
		dataReviver: config.dataReviver,
		deep,
		instance
	});

	return instance;
};
