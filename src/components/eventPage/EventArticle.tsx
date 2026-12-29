import { FilePdfOutlined } from '@ant-design/icons';
import { Image } from 'antd';
import { observer } from 'mobx-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { styled } from 'styled-components';
import { descriptionHtml, eventPagePath, formatEventDate, IEventPage } from '../../utils/eventPageHelper';
import { useMobxStore } from '../../utils/mobxStore';
import { safeHref } from '../../utils/simpleHtml';
import { mobileMediaQuery } from '../../utils/useIsMobile';
import CustomCKEditor from '../htmlEditor/CustomCKEditor';

const Header = styled.div`
  h1,
  h2 {
    font-size: 22px;
    line-height: 1.3;
    margin: 0;
    overflow-wrap: anywhere;
  }
`;
const Meta = styled.div`
  opacity: 0.7;
  margin-bottom: 12px;
`;
/** The text beside the images, below each other on a phone or without images */
const Columns = styled.div<{ $two: boolean }>`
  display: grid;
  grid-template-columns: ${({ $two }) => ($two ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)')};
  gap: 24px;
  ${mobileMediaQuery} {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
`;
const Text = styled.div`
  font-size: 15px;
  line-height: 1.6;
  overflow-wrap: anywhere;
`;
const Links = styled.ul`
  list-style: none;
  margin: 16px 0 0 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  font-size: 15px;
  a {
    display: inline-block;
    padding: 4px 0;
  }
`;
const Figure = styled.figure`
  margin: 0 0 16px 0;
  figcaption {
    font-size: 13px;
    opacity: 0.8;
    margin-top: 4px;
  }
`;

/** Image sets the size as inline style on both the wrapper and the image, it is overridden the same way */
const imageStyles = {
  root: { maxWidth: '100%', height: 'auto' },
  image: { maxWidth: '100%', height: 'auto' }
};

interface IEventArticleProps {
  event: IEventPage;
  /** On a page with several events the heading links to the page of the event */
  linkHeading?: boolean;
  /** Below the links, e.g. the buttons of the administrator */
  children?: React.ReactNode;
}

/** The text, links, maps and images of an event */
const EventArticle = observer(({ event, linkHeading = false, children }: IEventArticleProps) => {
  const { clubModel } = useMobxStore();
  const { t, i18n } = useTranslation();
  const images = event.files.filter(file => file.imageWidth && file.imageHeight);
  const documents = event.files.filter(file => !file.imageWidth || !file.imageHeight);
  const links = [
    ...(event.url
      ? [{ name: event.source === 'eventor' ? 'Eventor' : t('eventPage.MoreInformation'), url: event.url }]
      : []),
    ...event.links
  ].filter(link => safeHref(link.url));

  return (
    <article>
      <Header>
        {linkHeading ? (
          <h2>
            <Link to={eventPagePath(event)}>{event.name}</Link>
          </h2>
        ) : (
          <h1>{event.name}</h1>
        )}
        <Meta>
          {[
            formatEventDate(event.date, i18n.language),
            event.place,
            event.startCount ? t('eventPage.Starters', { count: event.startCount }) : null
          ]
            .filter(Boolean)
            .join(' · ')}
        </Meta>
      </Header>
      <Columns $two={images.length > 0}>
        <div>
          {event.description ? (
            <Text>
              <CustomCKEditor isReadOnly data={descriptionHtml(event.description)} onReady={() => undefined} />
            </Text>
          ) : null}
          {links.length + documents.length > 0 ? (
            <Links>
              {links.map((link, index) => (
                <li key={`${index}#${link.url}`}>
                  <a href={safeHref(link.url)} target="_blank" rel="noopener noreferrer">
                    {link.name}
                  </a>
                </li>
              ))}
              {documents.map(file => (
                <li key={file.fileId}>
                  <a href={clubModel.attachmentUrl + file.fileId} target="_blank" rel="noopener noreferrer">
                    <FilePdfOutlined aria-hidden /> {file.caption || file.fileName}
                  </a>
                </li>
              ))}
            </Links>
          ) : null}
          {children}
        </div>
        {images.length > 0 ? (
          <div>
            <Image.PreviewGroup>
              {images.map(file => (
                <Figure key={file.fileId}>
                  <Image
                    src={clubModel.attachmentUrl + file.fileId}
                    alt={file.caption || event.name}
                    width={file.imageWidth ?? undefined}
                    height={file.imageHeight ?? undefined}
                    loading="lazy"
                    styles={imageStyles}
                  />
                  {file.caption ? <figcaption>{file.caption}</figcaption> : null}
                </Figure>
              ))}
            </Image.PreviewGroup>
          </div>
        ) : null}
      </Columns>
    </article>
  );
});

export default EventArticle;
