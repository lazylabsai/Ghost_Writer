/**
 * Replaces placeholders like {{TEXT}} in the JSON object with actual values.
 * Copied from Pluely's deepVariableReplacer
 */
export function deepVariableReplacer<T>(
    node: T,
    variables: Record<string, string>
): T {
    if (typeof node === "string") {
        let result: string = node;
        for (const [key, value] of Object.entries(variables)) {
            // Replace {{KEY}} with value
            result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), value);
        }
        return result as T;
    }
    if (Array.isArray(node)) {
        return node.map((item) => deepVariableReplacer(item, variables)) as T;
    }
    if (node && typeof node === "object") {
        const record = node as Record<string, unknown>;
        const newNode: Record<string, unknown> = {};
        for (const key in record) {
            newNode[key] = deepVariableReplacer(record[key], variables);
        }
        return newNode as T;
    }
    return node;
}
