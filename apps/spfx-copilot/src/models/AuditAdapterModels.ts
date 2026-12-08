export interface IGraphError {
  statusCode?: number;
  code?: string;
  message?: string;
  body?: string;
}

/** Shape of the MSAL and SPFx authentication errors surfaced by AadHttpClient. */
export interface IArmError {
  errorCode?: string;
  errorMessage?: string;
  message?: string;
}

/** Structured error body returned by Azure Resource Manager. */
export interface IArmResponseBody {
  error?: {
    code?: string;
    message?: string;
  };
}
