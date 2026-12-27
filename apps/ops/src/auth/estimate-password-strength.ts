import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { adjacencyGraphs, dictionary } from '@zxcvbn-ts/language-common';

const estimator = new ZxcvbnFactory({
  graphs: adjacencyGraphs,
  dictionary,
});

export function estimatePasswordStrength(password: string) {
  return estimator.check(password, ['trotxi']).score;
}
