const { ESLint } = require('eslint');

const WARNING_BUDGETS = Object.freeze({
    '@typescript-eslint/no-unused-vars': 242,
    '@typescript-eslint/no-explicit-any': 560,
});

async function main() {
    const eslint = new ESLint();
    const results = await eslint.lintFiles(['.']);
    const formatter = await eslint.loadFormatter('stylish');
    const errorCount = results.reduce((total, result) => total + result.errorCount, 0);
    const warningCounts = new Map();

    for (const result of results) {
        for (const message of result.messages) {
            if (message.severity !== 1 || !message.ruleId) continue;
            warningCounts.set(message.ruleId, (warningCounts.get(message.ruleId) || 0) + 1);
        }
    }

    const formatted = formatter.format(results.filter((result) => result.messages.length > 0));
    if (formatted) {
        process.stdout.write(formatted);
    }

    const regressions = [];
    for (const [ruleId, count] of warningCounts) {
        const budget = WARNING_BUDGETS[ruleId];
        if (budget === undefined) {
            regressions.push(`${ruleId}: ${count} warning(s), no warning budget`);
        } else if (count > budget) {
            regressions.push(`${ruleId}: ${count} warning(s), budget ${budget}`);
        }
    }

    if (errorCount > 0 || regressions.length > 0) {
        if (regressions.length > 0) {
            console.error('\nLint debt increased:');
            for (const regression of regressions) {
                console.error(`- ${regression}`);
            }
        }
        process.exitCode = 1;
        return;
    }

    const summary = Object.entries(WARNING_BUDGETS)
        .map(([ruleId, budget]) => `${ruleId} ${warningCounts.get(ruleId) || 0}/${budget}`)
        .join(', ');
    console.log(`\nLint passed. Existing debt may decrease but cannot increase: ${summary}.`);
}

main().catch((error) => {
    console.error('Lint debt check failed:', error);
    process.exitCode = 1;
});
