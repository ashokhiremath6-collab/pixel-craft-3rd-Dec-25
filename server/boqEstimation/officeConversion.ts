import libre from "libreoffice-convert";
import path from "node:path";

export function convertBoqOffice(bytes: Buffer, format: "doc" | "txt"): Promise<Buffer> {
  const options = {
    // Nix installs office tools outside the hardcoded /usr/bin locations used
    // by libreoffice-convert. Resolve candidates from the runtime search path.
    sofficeBinaryPaths: (process.env.PATH ?? "").split(path.delimiter)
      .filter(Boolean).map(directory => path.join(directory, "soffice")),
    execOptions: { timeout: 30000, maxBuffer: 8 * 1024 * 1024 },
  };
  return new Promise((resolve, reject) => {
    libre.convertWithOptions(bytes, format, undefined, options,
      (error, result) => error ? reject(error) : resolve(result));
  });
}
