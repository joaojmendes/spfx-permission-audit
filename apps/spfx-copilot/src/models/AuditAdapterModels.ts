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
