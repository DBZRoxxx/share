import { AlertTriangle, RotateCw } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from './ui/button'

/**
 * Keeps one broken screen from blanking the whole window: shows what happened
 * and a way back, while calls, chat sync and the title bar keep running.
 */
export class ScreenErrorBoundary extends Component<
  { children: ReactNode; onReset: () => void; resetKey: string },
  { error: Error | null; key: string }
> {
  override state = { error: null as Error | null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  static getDerivedStateFromProps(
    props: { resetKey: string },
    state: { error: Error | null; key: string },
  ) {
    // Moving to another screen clears the error.
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[screen] crashed', error, info.componentStack)
  }

  override render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <AlertTriangle className="text-warning size-10" />
        <div>
          <h1 className="text-xl font-semibold">Algo deu errado nesta tela</h1>
          <p className="text-muted mt-1 max-w-md text-sm">{this.state.error.message}</p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            this.setState({ error: null })
            this.props.onReset()
          }}
        >
          <RotateCw /> Voltar
        </Button>
      </div>
    )
  }
}
