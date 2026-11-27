import { Component } from 'react'
import { AppMain, Button, Document, Notice } from '@qg/ui/chakra'

export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[qg]', this.props.module, error, info.componentStack)
  }

  componentDidUpdate(prevProps) {
    if (prevProps.module !== this.props.module && this.state.error) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <AppMain className="module-crash-panel">
        <Document>
          <Notice>
            Le module « {this.props.module} » a planté. Les autres modules restent utilisables -
            change de module dans le rail.
          </Notice>
          <pre className="module-crash">{this.state.error.stack ?? String(this.state.error)}</pre>
          <Button className="primary" onClick={() => this.setState({ error: null })}>Réessayer</Button>
        </Document>
      </AppMain>
    )
  }
}
