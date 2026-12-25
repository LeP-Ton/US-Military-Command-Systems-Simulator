export const saveVersion = 3;

export function supportsSaveVersion(version: unknown): version is number {
  return version === 1 || version === 2 || version === saveVersion;
}
