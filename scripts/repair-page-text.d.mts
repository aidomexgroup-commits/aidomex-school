export interface TextChange { id: string; slug: string; name: string; column: string; field: string; before: string; after: string; cut: boolean }
export declare const SELECT: string;
export declare function findDamage(rows: any[]): TextChange[];
export declare function buildStatements(changes: TextChange[], action?: string, now?: string): string[];
export declare function reverse(changes: TextChange[]): TextChange[];
