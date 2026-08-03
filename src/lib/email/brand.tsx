import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Body, Column, Container, Head, Heading, Hr, Html, Preview, Row, Text } from "react-email";

// Shared brand tokens for transactional email. Warm off-white surface, ink text,
// dashed hairlines, mono labels. Inline styles only: email clients drop <style>.
export const SURFACE = "#f8f7f3";
export const INK = "#000000";
export const BODY_INK = "rgba(0,0,0,0.7)";
export const MUTED = "rgba(0,0,0,0.45)";
export const DASHED = "rgba(0,0,0,0.25)";
export const MONO_STACK = "ui-monospace, Menlo, monospace";
export const SANS_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// Body copy inside the frame. Shared so sibling templates read identically.
export const bodyTextStyle: CSSProperties = {
  margin: "16px 0 0 0",
  fontFamily: SANS_STACK,
  fontSize: "14px",
  lineHeight: "1.5",
  color: BODY_INK,
};

export function BrandEmail(props: {
  eyebrow: string;
  preview: string;
  heading: string;
  children: ReactNode;
  footnote?: ReactNode;
}): ReactElement {
  return (
    <Html>
      <Head />
      <Preview>{props.preview}</Preview>
      <Body style={surfaceStyle}>
        <Container style={frameStyle}>
          <Row>
            <Column style={innerStyle}>
              <Text style={eyebrowStyle}>{`VCOS / ${props.eyebrow}`}</Text>
              <Heading style={headingStyle}>{props.heading}</Heading>
              {props.children}
              <Hr style={dividerStyle} />
              {props.footnote ? <Text style={footnoteStyle}>{props.footnote}</Text> : null}
            </Column>
          </Row>
        </Container>
      </Body>
    </Html>
  );
}

const surfaceStyle: CSSProperties = { backgroundColor: SURFACE, padding: "40px 16px" };

const frameStyle: CSSProperties = {
  maxWidth: "480px",
  backgroundColor: SURFACE,
  border: `1px dashed ${DASHED}`,
};

const innerStyle: CSSProperties = { padding: "32px" };

const eyebrowStyle: CSSProperties = {
  margin: "0",
  fontFamily: MONO_STACK,
  fontSize: "10px",
  lineHeight: "1.4",
  letterSpacing: "0.25em",
  textTransform: "uppercase",
  color: MUTED,
};

const headingStyle: CSSProperties = {
  margin: "20px 0 0 0",
  fontFamily: SANS_STACK,
  fontSize: "24px",
  lineHeight: "1.15",
  letterSpacing: "-0.02em",
  fontWeight: 600,
  color: INK,
};

const dividerStyle: CSSProperties = { margin: "24px 0 0 0", borderTop: `1px dashed ${DASHED}` };

const footnoteStyle: CSSProperties = {
  margin: "16px 0 0 0",
  fontFamily: MONO_STACK,
  fontSize: "11px",
  lineHeight: "1.5",
  color: MUTED,
};
