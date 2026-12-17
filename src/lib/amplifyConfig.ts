/**
 * Configures Amplify on the client when amplify_outputs.json is present.
 * Uses Vite glob import so CI builds succeed before an AWS sandbox or pipeline deploy runs.
 */
import { Amplify, type ResourcesConfig } from 'aws-amplify';

const outputModules = import.meta.glob<Record<string, unknown>>('/amplify_outputs.json', {
  eager: true,
});

const rawOutputs = outputModules['/amplify_outputs.json'];
const outputs =
  rawOutputs && 'default' in rawOutputs
    ? (rawOutputs.default as ResourcesConfig)
    : (rawOutputs as ResourcesConfig | undefined);

export const isAmplifyConfigured = Boolean(outputs && Object.keys(outputs).length > 0);

if (isAmplifyConfigured && outputs) {
  Amplify.configure(outputs);
}
