// Cloudflare's email decoder needs JavaScript. Exempt only this public
// address with its HTML directives. Keep the markup entirely static.
const contactLink =
    '<!--email_off--><a href="mailto:contact@melolist.com?subject=%5BMeloList%5D%20">contact@melolist.com</a><!--/email_off-->';

export function Contact() {
    return <span dangerouslySetInnerHTML={{ __html: contactLink }} />;
}
