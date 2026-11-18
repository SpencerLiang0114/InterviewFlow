// Used by both the isolated judge and the downloaded example runner.
export function matchesOutput(actual, expected, comparison) {
  if (comparison === 'text') {
    const normalize = (s) =>
      s
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .trimEnd();
    return normalize(actual) === normalize(expected);
  }
  function key(value, depth = 0) {
    if (Array.isArray(value)) {
      const items = value.map((item) => key(item, depth + 1));
      if (comparison === 'nested_unordered' || (comparison === 'unordered' && depth === 0))
        items.sort();
      return '[' + items.join(',') + ']';
    }
    if (value && typeof value === 'object') {
      return (
        '{' +
        Object.keys(value)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + key(value[k], depth + 1))
          .join(',') +
        '}'
      );
    }
    return typeof value === 'bigint' ? String(value) : JSON.stringify(value);
  }
  const parse = (s) =>
    JSON.parse(s, (_key, value, ctx) =>
      typeof value === 'number' && !Number.isSafeInteger(value) && /^-?\d+$/.test(ctx?.source ?? '')
        ? BigInt(ctx.source)
        : value,
    );
  try {
    return key(parse(actual)) === key(parse(expected));
  } catch {
    return false;
  }
}
