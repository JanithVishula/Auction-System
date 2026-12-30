import { ButtonLink } from '../components/controls.js';
import { Page } from '../components/Page.js';

export function NotFoundPage() {
  return (
    <Page title="Page not found">
      <p>The address may be mistyped, or the page may have moved.</p>
      <ButtonLink to="/">Go to the home page</ButtonLink>
    </Page>
  );
}
