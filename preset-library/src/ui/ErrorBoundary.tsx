import { Component, type ReactNode } from "react";
import { clearStoredState } from "./storage";

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/** Last line of defence: a render error shows a recovery screen instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>The preset library hit an error and stopped. Your prompt and presets are saved in this browser.</p>
        <p className="muted small">{error.message}</p>
        <div className="row">
          <button className="btn" onClick={() => location.reload()}>Reload</button>
          <button
            className="btn ghost"
            onClick={() => {
              clearStoredState();
              location.reload();
            }}
          >
            Reset saved data and reload
          </button>
        </div>
        <p className="muted small">Reset clears your saved prompt, presets, looks and palettes. Use it only if Reload does not help.</p>
      </div>
    );
  }
}
