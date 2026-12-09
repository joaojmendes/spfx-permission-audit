/**
 * Controlled diagnostic mode for STAGE D. Appending ?armDiagnostics=skip
 * to the component iframe URL disables the Azure Resource Manager scan
 * without touching the tool properties, so Graph and SharePoint requests
 * still run. This isolates the ARM token acquisition path: if the audit
 * completes with the flag and fails without it, the failure is conclusively
 * in Azure sign-in, not in the audit pipeline or the host in general.
 *
 * The flag only ever removes a scan; it can never add one.
 */
export function isArmScanSkippedForDiagnostics(
  search: string | undefined,
): boolean {
  if (!search) return false;
  try {
    return (
      new URLSearchParams(search).get("armDiagnostics")?.toLowerCase() ===
      "skip"
    );
  } catch {
    return false;
  }
}