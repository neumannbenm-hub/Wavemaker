/** Time helpers kept outside components (React components must render the same way every time). */
export const fromNow = (days: number) => new Date(Date.now() + days * 86400_000);
export const isoFromNow = (days: number) => fromNow(days).toISOString();
export const dateFromNow = (days: number) => fromNow(days).toISOString().slice(0, 10);
