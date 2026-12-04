export default function LoadingScreen({ message = 'Loading...' }) {
  return (
    <div className="app-loading" role="status">
      <div className="app-loading-spinner" />
      <p>{message}</p>
    </div>
  );
}
