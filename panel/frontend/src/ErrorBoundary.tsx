import { Component, type ReactNode } from 'react';

interface Props { children: ReactNode; }
interface State { hasError: boolean; error?: Error; }

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) { super(props); this.state = { hasError: false }; }
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-gray-950 text-gray-100 flex items-center justify-center p-8">
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-6 max-w-lg">
            <h2 className="text-xl font-bold text-red-400 mb-2">⚠️ Error en el panel</h2>
            <p className="text-sm text-gray-400 mb-4">Ocurrió un error inesperado. Refrescá la página.</p>
            <pre className="text-xs text-red-300 bg-gray-950 rounded p-3 overflow-auto max-h-40">
              {this.state.error?.message}
            </pre>
            <button onClick={() => window.location.reload()}
              className="mt-4 bg-purple-600 hover:bg-purple-500 px-4 py-2 rounded text-sm font-medium">
              🔄 Recargar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
