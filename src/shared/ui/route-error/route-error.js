import { useEffect } from "react";
import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import * as Sentry from "@sentry/react";
import { Box, Button, Typography } from "@mui/material";

// errorElement of the root route. React Router catches render errors itself, so
// without this they never reach Sentry (nor window.onerror).
const RouteError = () => {
  const error = useRouteError();
  // an unknown URL arrives here as a 404 response; that is not a bug to report
  const isNotFound = isRouteErrorResponse(error);

  useEffect(() => {
    if (!isNotFound) Sentry.captureException(error);
  }, [error, isNotFound]);

  const message = isNotFound ? `${error.status} ${error.statusText}` : error?.message || String(error);

  return (
    <Box sx={{ p: 4, textAlign: "center" }}>
      <Typography variant="h6" gutterBottom>
        {isNotFound ? "Page not found" : "Something went wrong"}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {message}
      </Typography>
      <Button
        variant="contained"
        onClick={() => (isNotFound ? window.location.assign("/") : window.location.reload())}
      >
        {isNotFound ? "Go to home page" : "Reload"}
      </Button>
    </Box>
  );
};

export default RouteError;
