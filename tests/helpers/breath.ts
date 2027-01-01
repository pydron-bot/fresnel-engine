import { afterEach } from 'vitest';

// A file of long tests that never wait keeps its worker's thread to itself. The runner's answers to its reports then lie
// unread, and after 60 s it gives up: every test passed, and the run fails ('Timeout calling "onTaskUpdate"'). So after
// each test the worker gets to its messages. (The real one: a test may have put its own clock there.)
const soon = setImmediate;
afterEach(() => new Promise<void>((done) => void soon(done)));
