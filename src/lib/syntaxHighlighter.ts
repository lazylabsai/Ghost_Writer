import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('csharp', csharp);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('python', python);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);

const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
    c: 'cpp',
    'c++': 'cpp',
    cs: 'csharp',
    html: 'xml',
    js: 'javascript',
    jsx: 'javascript',
    md: 'xml',
    py: 'python',
    shell: 'bash',
    sh: 'bash',
    ts: 'typescript',
    tsx: 'typescript',
};

export function highlightCodeLine(code: string, requestedLanguage?: string): string {
    const normalized = requestedLanguage?.trim().toLowerCase() || '';
    const language = LANGUAGE_ALIASES[normalized] || normalized;
    if (!language || !hljs.getLanguage(language)) {
        return hljs.highlightAuto(code, ['javascript', 'typescript', 'python', 'json']).value;
    }
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}
