export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits while `busy`, up to `most` ms by the clock: naps run late, and counted they add up past what a caller waits. */
export async function whileBusy(busy: () => unknown, most: number) {
	for (const end = Date.now() + most; busy() && Date.now() < end; ) await sleep(50);
}
