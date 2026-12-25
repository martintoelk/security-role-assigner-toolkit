type Row = Record<string, unknown>;

/** Turns 1 into a readable, valid GUID. */
export const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const BU_NAME = "_businessunitid_value@OData.Community.Display.V1.FormattedValue";
export const businessUnit = (n: number, name: string) => ({ _businessunitid_value: guid(n), [BU_NAME]: name });

/** In-memory stand-in for the ToolBox host. Answers only the entity sets this tool reads and throws on anything else. */
export class FakeHost {
    sets: Record<string, Row[]> = { teams: [], systemusers: [], roles: [], teamrolescollection: [], systemuserrolescollection: [], teammemberships: [], solutions: [], solutioncomponents: [], organizations: [{ orgdborgsettings: "<OrgSettings />" }] };
    pageSize = 5000;
    requests: string[] = [];
    /** Entity sets that can't be read. */
    denied: string[] = [];
    writes: unknown[][] = [];
    /** Return a message to refuse a write. Gets the target id and the role id. */
    refuse: (target: string, role: string) => string | undefined = () => undefined;

    private readonly write = (verb: string) => async (...args: unknown[]) => {
        const refused = this.refuse(String(args[1]), String(args.at(-1)));
        if (refused) throw new Error(refused);
        this.writes.push([verb, ...args]);
    };

    readonly api = { queryData: async (path: string) => this.query(path), associate: this.write("associate"), disassociate: this.write("disassociate") };

    install(toolbox: Row = {}) {
        Object.assign(globalThis, { window: { toolboxAPI: toolbox, dataverseAPI: { ...this.api } } });
        return this;
    }

    private query(path: string) {
        this.requests.push(path);
        const [set, rest = ""] = path.split("?");
        if (this.denied.includes(set) || !this.sets[set]) throw new Error(`Can't read ${set}`);
        const wanted = [...rest.matchAll(/(teamid|systemuserid) eq ([0-9a-f-]+)/g)];
        const rows = this.sets[set].filter((row) => wanted.length === 0 || wanted.some(([, column, value]) => row[column] === value)).filter((row) => !rest.includes("teamtype ne 1") || row.teamtype !== 1);
        const skip = Number(/\$skiptoken=(\d+)/.exec(rest)?.[1] ?? 0);
        const more = skip + this.pageSize < rows.length;
        return { value: rows.slice(skip, skip + this.pageSize), ...(more && { "@odata.nextLink": `https://org.crm4.dynamics.com/api/data/v9.2/${set}?${rest.replace(/&\$skiptoken=\d+/, "")}&$skiptoken=${skip + this.pageSize}` }) };
    }
}
