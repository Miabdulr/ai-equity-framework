import React from 'react'
import ReactDOM from 'react-dom/client'
import AIDashboard from './AIDashboard.jsx'

// Mount the dashboard to the #root div in index.html
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AIDashboard />
  </React.StrictMode>,
)
