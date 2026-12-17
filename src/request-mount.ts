import type { MinahasaRequest } from './types.js';

const matchedPrefixKey = Symbol.for('minahasa.request.matchedPrefix');
type MountedRequest = MinahasaRequest & { [matchedPrefixKey]?: string | undefined };

export function getMatchedPrefix(request: MinahasaRequest): string | undefined {
  return (request as MountedRequest)[matchedPrefixKey];
}

export function setMatchedPrefix(request: MinahasaRequest, prefix: string | undefined) {
  const mounted = request as MountedRequest;
  const previous = mounted[matchedPrefixKey];
  mounted[matchedPrefixKey] = prefix;
  return previous;
}
