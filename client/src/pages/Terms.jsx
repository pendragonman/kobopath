import { Link } from "react-router-dom";
import LegalPage from "../components/LegalPage";
import { CONTACT_EMAIL } from "../legal";

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

const sections = [
  {
    id: "agreement",
    heading: "Agreeing to these terms",
    body: (
      <p>
        These terms are an agreement between you and Abdul-Samad Owoseni, who runs KoboPath
        (“we”, “us”). By creating an account or using KoboPath, including the demo, you agree to
        them. If you don’t agree, please don’t use the service. Our{" "}
        <Link to="/privacy">Privacy Policy</Link> explains how we handle your data.
      </p>
    ),
  },
  {
    id: "eligibility",
    heading: "Who can use KoboPath",
    body: (
      <p>
        You must be at least 18 years old and able to enter into a binding agreement. Accounts
        are for one person; please don’t share yours.
      </p>
    ),
  },
  {
    id: "account",
    heading: "Your account",
    body: (
      <ul>
        <li>Give accurate details when you sign up and keep your email address current.</li>
        <li>
          Keep your password safe. You’re responsible for activity on your account; tell us
          straight away at {mail} if you think someone else has accessed it.
        </li>
        <li>You can delete your account at any time from Settings.</li>
      </ul>
    ),
  },
  {
    id: "service",
    heading: "What KoboPath is (and isn’t)",
    body: (
      <>
        <p>
          KoboPath is a tool for recording and organising your own money: accounts, transactions,
          budgets, goals and reports. It works with the information you enter or import. It does
          not connect to your bank, move money or make payments.
        </p>
        <p>
          <strong>KoboPath is not financial advice.</strong> Balances, charts and summaries are
          only as accurate as the records you give it. Check important figures against your bank
          statements, and talk to a qualified professional before making financial, tax or
          investment decisions.
        </p>
      </>
    ),
  },
  {
    id: "beta",
    heading: "Beta, pricing and changes",
    body: (
      <p>
        KoboPath is in beta and is free to use while it is. We may add, change or remove
        features as it develops. If we introduce paid plans, we’ll tell you in advance and you
        won’t be charged unless you choose to sign up for one.
      </p>
    ),
  },
  {
    id: "data",
    heading: "Your data",
    body: (
      <p>
        You own the records you put into KoboPath. You give us permission to store and process
        them only so we can run the service for you, as described in the{" "}
        <Link to="/privacy">Privacy Policy</Link>. You can export your transactions or delete
        everything at any time.
      </p>
    ),
  },
  {
    id: "acceptable-use",
    heading: "Acceptable use",
    body: (
      <>
        <p>Please don’t:</p>
        <ul>
          <li>break the law or use KoboPath to support illegal activity;</li>
          <li>try to access other people’s accounts or data;</li>
          <li>probe, disrupt or overload the service, or get around its security limits;</li>
          <li>use bots or scripts to create accounts or demo sessions in bulk; or</li>
          <li>copy, resell or reverse-engineer the service.</li>
        </ul>
      </>
    ),
  },
  {
    id: "demo",
    heading: "The demo",
    body: (
      <p>
        The live demo creates a temporary account filled with made-up sample data. Anything you
        change there is deleted within 24 hours and can’t be moved to a real account.
      </p>
    ),
  },
  {
    id: "availability",
    heading: "Availability",
    body: (
      <p>
        We work to keep KoboPath running, but we can’t promise it will always be available or
        free of errors. It may be unavailable during maintenance or because of problems with
        our hosting providers.
      </p>
    ),
  },
  {
    id: "ending",
    heading: "Ending your use",
    body: (
      <p>
        You can stop using KoboPath and delete your account whenever you like. We may suspend
        or close an account that breaks these terms or puts the service or other people at
        risk. Where reasonable, we’ll tell you first and give you a chance to export your data.
      </p>
    ),
  },
  {
    id: "disclaimer",
    heading: "Disclaimer and liability",
    body: (
      <>
        <p>
          KoboPath is provided “as is” and “as available”. To the extent the law allows, we make
          no warranties about it, including that it will be accurate, uninterrupted or fit for a
          particular purpose.
        </p>
        <p>
          To the extent the law allows, we aren’t liable for indirect or consequential losses,
          or for financial decisions you make based on what KoboPath shows. Nothing in these
          terms limits liability that can’t be limited by law, or your rights as a consumer.
        </p>
      </>
    ),
  },
  {
    id: "law",
    heading: "Governing law",
    body: (
      <p>
        These terms are governed by the laws of the Federal Republic of Nigeria. If a dispute
        comes up, please contact us first so we can try to resolve it informally.
      </p>
    ),
  },
  {
    id: "changes",
    heading: "Changes to these terms",
    body: (
      <p>
        We may update these terms. We’ll change the effective date above, and for significant
        changes we’ll let you know in the app or by email before they apply. If you keep using
        KoboPath after that, the new terms apply.
      </p>
    ),
  },
  {
    id: "contact",
    heading: "Contact",
    body: <p>Questions about these terms: {mail}.</p>,
  },
];

function Terms() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={
        <p>
          These terms set out the rules for using KoboPath. We’ve tried to keep them short and
          in plain language.
        </p>
      }
      sections={sections}
      other={{ to: "/privacy", label: "Privacy Policy" }}
    />
  );
}

export default Terms;
