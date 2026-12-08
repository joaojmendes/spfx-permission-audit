import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  BaseCopilotComponent,
  createCopilotTextContent,
} from "@microsoft/sp-copilot-component";
import {
  runAuditQuery,
  type IAuditDataSource,
  type IAuditSnapshot,
} from "@spfx-permission-audit/audit-core";
import { createCopilotAuditDataSource } from "../../adapters/createCopilotAuditDataSource";
import PermissionAudit from "./components/PermissionAudit";
import type {
  IPermissionAuditCopilotComponentProperties,
  IPermissionAuditProps,
} from "../../models/PermissionAuditComponentModels";
import type { IAuditModelContextUpdate } from "../../models/AuditBridgeModels";
import * as strings from "PermissionAuditCopilotComponentStrings";
import { buildAuditModelContext } from "../../utils/buildAuditModelContext";
import { resolveAuditPresentation } from "../../utils/resolveAuditPresentation";
import { resolveFunctionAppScan } from "../../utils/resolveFunctionAppScan";

export default class PermissionAuditCopilotComponent extends BaseCopilotComponent<IPermissionAuditCopilotComponentProperties> {
  private _root: Root | undefined;
  private _dataSource: IAuditDataSource | undefined;
  private _configurationError: string | undefined;
  private _formatter: Intl.DateTimeFormat | undefined;
  private _snapshot: IAuditSnapshot | undefined;

  protected async onInit(): Promise<void> {
    // The component owns its frame; the default body margin would add scrollbars.
    this.context.domElement.ownerDocument.body.style.margin = "0";
    this._formatter = new Intl.DateTimeFormat(
      this.context.pageContext.cultureInfo.currentCultureName || undefined,
      { dateStyle: "medium", timeStyle: "short" },
    );
    await this._configure();
  }

  protected render(): void {
    const props: IPermissionAuditProps = {
      presentation: resolveAuditPresentation(this.properties),
      dataSource: this._dataSource,
      configurationError: this._configurationError,
      context: this.context,
      hostContext: this.hostContext,
      formatDate: this._formatDate,
      onRetryConfiguration: this._retryConfiguration,
      onExpand: this._expand,
      onSnapshotLoaded: this._handleSnapshot,
    };
    if (!this._root) this._root = createRoot(this.context.domElement);
    this._root.render(React.createElement(PermissionAudit, props));
  }

  protected async onTeardown(): Promise<void> {
    this._root?.unmount();
    this._root = undefined;
  }

  private async _configure(): Promise<void> {
    this._configurationError = undefined;
    try {
      const { query } = resolveAuditPresentation(this.properties);
      this._dataSource = await createCopilotAuditDataSource(
        this.context,
        resolveFunctionAppScan(query),
      );
    } catch (error) {
      this._dataSource = undefined;
      this._configurationError =
        error instanceof Error ? error.message : strings.ConfigurationFailed;
      console.error("Permission Audit configuration failed.", error);
    }
  }

  private readonly _formatDate = (value: Date | string): string =>
    (this._formatter ?? new Intl.DateTimeFormat()).format(
      typeof value === "string" ? new Date(value) : value,
    );

  private readonly _retryConfiguration = (): void => {
    this._configure()
      .then(() => this.render())
      .catch((error) => {
        console.error("Permission Audit configuration failed.", error);
      });
  };

  private readonly _expand = (): void => {
    this.requestDisplayModeAsync("fullscreen").catch((error) => {
      console.error("Permission Audit fullscreen request failed.", error);
    });
  };

  /** Shares the deterministic answer to the request with Copilot. */
  private readonly _handleSnapshot = (snapshot: IAuditSnapshot): void => {
    // Latch synchronously so a redelivered snapshot is deduplicated while the
    // first publication is still in flight.
    if (snapshot === this._snapshot) return;
    this._snapshot = snapshot;
    let update: IAuditModelContextUpdate;
    try {
      const { query } = resolveAuditPresentation(this.properties);
      update = buildAuditModelContext(runAuditQuery(snapshot, query));
    } catch (error) {
      // A failed query must not latch: the audit app can redeliver the same
      // snapshot reference after a retry.
      this._snapshot = undefined;
      console.error("Permission Audit query failed.", error);
      return;
    }
    this.context.copilotBridge
      .updateModelContextAsync({
        content: [createCopilotTextContent(update.text)],
        structuredContent: update.structuredContent,
      })
      .catch((error) => {
        // A failed delivery must not latch either, so the same snapshot can be
        // republished after a retry.
        this._snapshot = undefined;
        console.error("Permission Audit model context update failed.", error);
      });
  };
}
