// When the 3D room can't start (no WebGL: a missing or disabled graphics driver, a virtual machine),
// the page stays usable: this card takes the 3D view's place, and App docks the step and lesson
// cards below it, so building, the lessons' text, the code and Build for Pico still work.
import { Component, type ReactNode } from "react";

export function SceneFallback({ detail }: { detail?: string }) {
  return (
    <div className="scene-fallback" role="status">
      <div className="float-card">
        <h2>The 3D view can't start on this computer</h2>
        <p>
          BreadPilot draws its 3D room with WebGL, and WebGL isn't available here. This usually means the graphics driver is missing or turned off, or BreadPilot runs in a virtual machine.
        </p>
        <p className="small muted">Everything else still works: the build steps and lessons as cards, the code, its checks and Build for Pico. Updating the graphics driver usually brings the 3D view back.</p>
        {detail ? <p className="small muted">Details: {detail}</p> : null}
      </div>
    </div>
  );
}

/**
 * Catches an error inside the 3D view so it can't take the whole page down; then shows SceneFallback
 * (user, 04/12/2026: the AppImage catalog's test machine, with no graphics card, showed an empty
 * window). The only check: a WebGL test before the view starts would cost a second graphics context
 * on every start.
 */
export class SceneBoundary extends Component<{ children: ReactNode; onFail(message: string): void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    console.error("The 3D view stopped:", error);
    this.props.onFail(error.message);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
