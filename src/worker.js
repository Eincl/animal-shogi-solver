import { search } from './search.js';
self.onmessage = ({ data }) => {
  const { id, state, rules, options } = data;
  try {
    const result = search(state, rules, { ...options, onProgress: result => self.postMessage({ id, type: 'progress', result }) });
    self.postMessage({ id, type: 'done', result });
  } catch (error) { self.postMessage({ id, type: 'error', message: error.message }); }
};
