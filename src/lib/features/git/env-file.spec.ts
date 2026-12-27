import { describe, expect, it } from 'vitest';
import { readEnvFile } from './env-file';

const read = (text: string) => {
	const { values, bad } = readEnvFile(text);
	return { ...Object.fromEntries(values), ...(bad ? { bad } : {}) };
};

describe('a pasted .env file', () => {
	it('takes names and values as they are written', () => {
		expect(
			read(`# the shop
PORT=8080

export API_URL = https://api.example.com/#top
EMPTY=
SPACES=a b c   # a note
COLOUR=#c65129
NOTE= # yours`)
		).toEqual({
			PORT: '8080',
			API_URL: 'https://api.example.com/#top',
			EMPTY: '',
			SPACES: 'a b c',
			COLOUR: '#c65129',
			NOTE: ''
		});
	});

	it('takes what stands in quotes, over several lines too', () => {
		expect(
			read(`A="one # two" # note
B='$HOME "x"'
C=\`it's\`
D="line\\nbreak \\"quoted\\" \\\\"
KEY="-----BEGIN KEY-----
abc=
-----END KEY-----"
LAST=1`)
		).toEqual({
			A: 'one # two',
			B: '$HOME "x"',
			C: "it's",
			D: 'line\nbreak "quoted" \\',
			KEY: '-----BEGIN KEY-----\nabc=\n-----END KEY-----',
			LAST: '1'
		});
	});

	it('lets the last of a name count, and takes lines from Windows', () => {
		expect(read('A=1\r\nB=2\r\nA=3')).toEqual({ A: '3', B: '2' });
	});

	it('names the first line that is none', () => {
		expect(read('A=1\nnot a line\nB=2')).toEqual({ A: '1', bad: 2 });
		expect(read('A=1\n\n2B=2')).toEqual({ A: '1', bad: 3 });
		expect(read('A=1\nB="never closed\nC=3')).toEqual({ A: '1', bad: 2 });
	});
});
