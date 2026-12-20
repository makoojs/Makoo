const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const TOKEN =
	/(\/\/.*$)|('(?:[^'\\]|\\.)*')|(&lt;\/?[a-zA-Z]+)|\b(import|from|const|let|null|true|false|function|return|new|export|default|if)\b|\b(\d+)\b|\b([a-zA-Z]+)(?=:)/gm;

function highlightLine(line: string): string {
	return escapeHtml(line).replace(TOKEN, (_m, comment, str, tag, keyword, num, prop) => {
		if (comment) return `<span class="tk-c">${comment}</span>`;
		if (str) return `<span class="tk-s">${str}</span>`;
		if (tag) return `<span class="tk-t">${tag}</span>`;
		if (keyword) return `<span class="tk-k">${keyword}</span>`;
		if (num) return `<span class="tk-n">${num}</span>`;
		return `<span class="tk-p">${prop}</span>`;
	});
}

export const highlightLines = (code: string) => code.split('\n').map((line) => highlightLine(line) || ' ');
