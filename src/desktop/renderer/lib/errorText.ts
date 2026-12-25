/** An error's own words, without Electron's "Error invoking remote method" prefix. */
export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']*': (Error: )?/, "");
