export type Row = Record<string, unknown>;

const API_PATH = /\/api\/data\/v[\d.]+\/(.+)$/;

/** The part after /api/data/vX.Y/, which is what the host's queryData expects. */
export function toQueryPath(link: string): string {
    const path = API_PATH.exec(link)?.[1];
    if (!path) throw new Error("Dataverse returned an unexpected next-page link.");
    return path;
}

/** Runs an OData query and follows every next-page link. */
export async function queryAll(path: string, onProgress?: (count: number) => void): Promise<Row[]> {
    const rows: Row[] = [];
    let next: string | undefined = path;
    while (next) {
        const page: { value?: Row[]; "@odata.nextLink"?: string } = await window.dataverseAPI.queryData(next);
        // The host answers {} when it can't read the response. That must not look like "no rows".
        if (!Array.isArray(page.value)) throw new Error("Dataverse returned an unexpected answer.");
        for (const row of page.value) rows.push(row);
        onProgress?.(rows.length);
        const link = page["@odata.nextLink"];
        next = link ? toQueryPath(link) : undefined;
    }
    return rows;
}

export const text = (row: Row, column: string): string => (row[column] == null ? "" : String(row[column]));
export const flag = (row: Row, column: string): boolean => row[column] === true || row[column] === 1;
export const id = (row: Row, column: string): string => text(row, column).toLowerCase();
export const formatted = (row: Row, column: string): string => text(row, `${column}@OData.Community.Display.V1.FormattedValue`);

/** Readable error text, without the prefix the ToolBox host puts in front of every failure. */
export const message = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
