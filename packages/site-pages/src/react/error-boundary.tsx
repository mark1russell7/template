/** A boundary for the render errors of one part of a page. The rest of the page stays usable. */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { errorMessage } from "@mark1russell7/text";
import { dropRejection } from "./memoize-promise.ts";

/** The properties of `ErrorBoundary`. */
export interface ErrorBoundaryProps {
  /** This function gives the content that shows in place of the children after an error. `reset` renders the children again. */
  readonly fallback: (error: Error, reset: () => void) => ReactNode;
  /** A new value clears the error, for example the path of a new page. */
  readonly resetKey?: unknown;
  /**
   * This function gets each error one time, with the stack of the components, for example to write a log record. React also
   * gives the error to `onCaughtError` of the root. The default of that option writes it to the console.
   */
  readonly onError?: ((error: Error, info: ErrorInfo) => void) | undefined;
  /** The part of the page that the boundary holds. */
  readonly children?: ReactNode;
}

/** The state of `ErrorBoundary`: the error that shows, and the key of the last render. */
export interface ErrorBoundaryState {
  readonly error: Error | undefined;
  readonly resetKey: unknown;
}

/** This function gives an `Error` for each thrown value. A value that is no `Error` becomes the `cause`. */
function errorOf(thrown: unknown): Error {
  return thrown instanceof Error ? thrown : new Error(errorMessage(thrown), { cause: thrown });
}

/**
 * This component stops a render error in one part of the page. It shows the fallback in place of its children, until the
 * reader starts `reset` or `resetKey` changes. It also gets the error of `React.lazy()` and of a promise that `use()` reads.
 * It does not get an error of an event handler or of the render on a server.
 *
 * @example
 * <ErrorBoundary resetKey={page.path} fallback={(error, reset) => <FailedPage error={error} retry={reset} />}>
 *   <Page page={page} />
 * </ErrorBoundary>
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: undefined, resetKey: this.props.resetKey };

  /** React calls this function with the thrown value, before it renders the fallback. */
  static getDerivedStateFromError(thrown: unknown): Partial<ErrorBoundaryState> {
    return { error: errorOf(thrown) };
  }

  /** React calls this function before each render. A new `resetKey` clears the error. */
  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    // NaN is not equal to NaN with `!==`, and the children then render and fail with no end
    return Object.is(props.resetKey, state.resetKey) ? null : { error: undefined, resetKey: props.resetKey };
  }

  /** React calls this function one time for each error, after the fallback shows. */
  override componentDidCatch(thrown: unknown, info: ErrorInfo): void {
    // Two children can fail in one commit, and the state then has only the last error. A thrown value that is no Error gets
    // the object of the fallback when that object is for this value
    const { error } = this.state;
    this.props.onError?.(!(thrown instanceof Error) && error !== undefined && Object.is(error.cause, thrown) ? error : errorOf(thrown), info);
  }

  private readonly reset = (): void => {
    dropRejection(this.state.error?.cause);
    dropRejection(this.state.error);
    this.setState({ error: undefined });
  };

  /** This function gives the children, or the fallback after an error. */
  override render(): ReactNode {
    return this.state.error === undefined ? this.props.children : this.props.fallback(this.state.error, this.reset);
  }
}
