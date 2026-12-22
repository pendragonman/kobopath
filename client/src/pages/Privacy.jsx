import LegalPage from "../components/LegalPage";
import { CONTACT_EMAIL } from "../legal";

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

// Keep this in step with what the code actually does. If a feature starts
// collecting or sharing something new, update this page in the same change.
const sections = [
  {
    id: "who",
    heading: "Who we are",
    body: (
      <p>
        KoboPath is a personal finance tracker run by Abdul-Samad Owoseni in Nigeria (“we”,
        “us”). We decide how the personal data described here is used, which makes us the data
        controller under the Nigeria Data Protection Act 2023. You can reach us at {mail}.
      </p>
    ),
  },
  {
    id: "collect",
    heading: "What we collect",
    body: (
      <>
        <h3>Information you give us</h3>
        <ul>
          <li>
            <strong>Account details:</strong> your name, email address and password. We store
            the password only as a one-way bcrypt hash, so we can’t read it.
          </li>
          <li>
            <strong>Google sign-in:</strong> if you use “Sign in with Google”, we receive your
            name, email address and Google account ID from Google. We don’t get your Google
            password or access to anything else in your Google account.
          </li>
          <li>
            <strong>Your financial records:</strong> the accounts, opening balances,
            transactions, descriptions, categories, budgets, savings goals, debts (including the names
            you write for people) and categorisation rules you enter or import. Your currency choice is stored too.
          </li>
        </ul>

        <h3>Statement imports</h3>
        <p>
          When you import a statement (PDF, CSV or Excel), the file is read in your browser. If a PDF
          has a password, the password is used only on your device to open it and is never sent to us. Only the rows you
          review and confirm are sent to us; the file itself is never uploaded or kept. KoboPath
          does not connect to your bank and never asks for bank logins.
        </p>

        <h3>Bank alerts</h3>
        <p>
          If you share a bank SMS to KoboPath, forward bank alert emails to your KoboPath address, or
          paste an alert in, we read
          the amount, direction, description and date to record the transaction, and keep a short
          log of each alert (its subject and what was recorded) so you can see what happened. The
          rest of the email isn’t stored. Only forward alert emails, and you can make a new
          address at any time to stop forwarding.
        </p>

        <h3>The KoboPath Android app</h3>
        <p>
          If you install the Android app and allow it to read SMS, it checks each message on your
          phone and sends us only those that look like bank alerts (an amount and a debit or credit,
          with an account or balance, or a bank as the sender). Messages with one-time passwords or
          codes, and personal messages, are never sent. If you also turn on notification access, the
          app reads notifications from bank and wallet apps (such as OPay, Moniepoint or Kuda), and
          those from Google Messages and Samsung Messages whose sender is named like a bank. It sends
          only the ones that show a payment; all other notifications are ignored. For each alert we
          keep the sender (for example your bank) and what was recorded, as with other alerts. You can
          disconnect the app at any time, in the app or by
          making a new alerts address on the Bank alerts page.
        </p>

        <h3>Support messages</h3>
        <p>
          If you write to us from the Help &amp; support page, we receive your name, email, the topic
          and your message (and your account id if you’re signed in) by email, and use them only to
          answer you.
        </p>

        <h3>Security information</h3>
        <ul>
          <li>
            Email verification codes, password-reset tokens (stored hashed) and their expiry
            times.
          </li>
          <li>A count of failed login attempts and any temporary lockout time.</li>
          <li>
            Your IP address, which our server uses briefly in memory to limit repeated login
            and sign-up attempts. We don’t store it in our database.
          </li>
        </ul>

        <h3>Stored on your device</h3>
        <p>
          Your browser’s local storage holds your sign-in token and your light/dark theme
          choice. We don’t use cookies for tracking, and there are no analytics, advertising or
          social-media trackers in KoboPath.
        </p>
      </>
    ),
  },
  {
    id: "use",
    heading: "How we use it",
    body: (
      <>
        <ul>
          <li>To create and run your account and show your dashboards, budgets and reports.</li>
          <li>
            To send emails you need: verification codes and password-reset links. We don’t send
            marketing email.
          </li>
          <li>To keep accounts secure, for example by locking an account after repeated failed logins.</li>
          <li>To find and fix problems with the service.</li>
        </ul>
        <p>
          We don’t sell your data, we don’t use it for advertising, and we don’t make automated
          decisions about you that have legal or similarly significant effects.
        </p>
      </>
    ),
  },
  {
    id: "basis",
    heading: "Our legal basis",
    body: (
      <ul>
        <li>
          <strong>Providing the service you asked for</strong> (performance of a contract):
          your account details and financial records.
        </li>
        <li>
          <strong>Legitimate interests</strong> in keeping KoboPath secure and working: security
          information and error logs.
        </li>
        <li>
          <strong>Your consent</strong> where you choose an optional feature, such as Google
          sign-in. You can withdraw consent at any time.
        </li>
      </ul>
    ),
  },
  {
    id: "sharing",
    heading: "Who we share it with",
    body: (
      <>
        <p>
          We use a small number of service providers to run KoboPath. They process data only to
          provide their service to us:
        </p>
        <ul>
          <li>
            <strong>Vercel</strong> hosts the app and its API. Like most web hosts, it keeps
            request logs, which include IP addresses.
          </li>
          <li>
            <strong>Neon</strong> hosts the PostgreSQL database where your account and records
            are stored.
          </li>
          <li>
            <strong>Google</strong> provides Google sign-in, sends our emails through Gmail, and
            serves the fonts the app uses (your browser requests them from Google, which sees
            your IP address).
          </li>
          <li>
            <strong>Cloudflare</strong> receives the bank alert emails you choose to forward to
            your KoboPath address and passes them to us. Shared or pasted SMS alerts go straight
            to us.
          </li>
          <li>
            <strong>Anthropic</strong> provides the optional AI features. On the Import page, only
            when you press <em>Let AI read the columns</em> or <em>Sort categories with AI</em> do
            we send it the first rows of that file, or the description, direction and amount of
            the rows being imported; long numbers such as account and reference numbers are masked
            first. When you ask the money assistant a question, we send your question, the recent
            messages in that chat, your first name and the figures needed to answer it (for
            example account names and balances, category totals, or matching transactions). To
            answer questions about public prices, the assistant can search the web through
            Anthropic; those searches contain only general words such as a product name, never
            your name or financial details. The assistant can also suggest adding, changing or deleting a transaction, but nothing changes unless you tap Confirm. AI features aren’t used in the demo.
          </li>
        </ul>
        <p>
          These providers may store or process data outside Nigeria, including in the United
          States and the European Union. Where that happens we rely on their contractual and
          security commitments to protect it.
        </p>
        <p>
          We will also disclose information if the law requires it, for example in response to
          a valid court order.
        </p>
      </>
    ),
  },
  {
    id: "retention",
    heading: "How long we keep it",
    body: (
      <ul>
        <li>
          <strong>Your account and records:</strong> until you delete your account. Deleting it
          in Settings removes your account and everything in it from our database straight
          away. The reason you choose when leaving (and any comment) is kept without your name,
          email or anything that links it to you. Copies may remain in our providers’ backups for a short period before they’re
          overwritten.
        </li>
        <li>
          <strong>Verification codes and reset links:</strong> they expire after 15 and 30
          minutes.
        </li>
        <li>
          <strong>Demo sessions:</strong> the throwaway demo account and its sample data are
          deleted within 24 hours.
        </li>
        <li>
          <strong>Hosting logs:</strong> kept by Vercel for its standard log retention period.
        </li>
      </ul>
    ),
  },
  {
    id: "rights",
    heading: "Your rights",
    body: (
      <>
        <p>Under the Nigeria Data Protection Act 2023 you can:</p>
        <ul>
          <li>ask for a copy of the personal data we hold about you;</li>
          <li>correct data that’s wrong (you can edit your name and records in the app);</li>
          <li>delete your account and data (Settings → Danger zone);</li>
          <li>
            receive all your data in a portable format (Settings → Your data → Download all
            data);
          </li>
          <li>object to, or ask us to restrict, how we use your data; and</li>
          <li>withdraw consent you’ve given.</li>
        </ul>
        <p>
          For anything you can’t do in the app, email {mail}. We’ll reply within 30 days. If
          you’re unhappy with how we’ve handled your data, you can complain to the Nigeria Data
          Protection Commission (NDPC).
        </p>
      </>
    ),
  },
  {
    id: "security",
    heading: "How we protect it",
    body: (
      <p>
        All traffic is encrypted with HTTPS. Passwords are hashed with bcrypt, reset tokens are
        hashed, and accounts are locked temporarily after repeated failed logins. Each person
        can only see their own data. No system is perfectly secure, so please use a strong,
        unique password. If we ever learn of a breach that affects your data, we’ll tell you and
        the NDPC as the law requires.
      </p>
    ),
  },
  {
    id: "children",
    heading: "Children",
    body: (
      <p>
        KoboPath is for people aged 18 and over. We don’t knowingly collect data from anyone
        younger. If you think a child has created an account, contact us and we’ll delete it.
      </p>
    ),
  },
  {
    id: "changes",
    heading: "Changes to this policy",
    body: (
      <p>
        If we change how we handle your data, we’ll update this page and its effective date.
        For significant changes we’ll also let you know in the app or by email before they take
        effect.
      </p>
    ),
  },
  {
    id: "contact",
    heading: "Contact",
    body: <p>Questions about this policy or your data: {mail}.</p>,
  },
];

function Privacy() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={
        <p>
          This policy explains what KoboPath collects, why, who it’s shared with and the choices
          you have. The short version: we collect what’s needed to run your account, we never
          sell it or show you ads, and you can export or delete it whenever you like.
        </p>
      }
      sections={sections}
      other={{ to: "/terms", label: "Terms of Service" }}
    />
  );
}

export default Privacy;
