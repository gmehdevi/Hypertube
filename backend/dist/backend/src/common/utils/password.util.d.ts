export declare function hashPassword(plain: string, rounds?: number): Promise<string>;
export declare function verifyPassword(plain: string, hash: string): Promise<boolean>;
