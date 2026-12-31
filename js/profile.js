// The profile is local. Reactions are kept only while this page is open.
(() => {
  "use strict";

  const paths = {
    home: "M1 11 12 1l11 10-2 2-1.6-1.4V22h-5.2v-7H9.8v7H4.6V11.6L3 13z",
    mail: "M2 4h20a1 1 0 0 1 1 1v1l-11 7L1 6V5a1 1 0 0 1 1-1ZM1 8.5l11 7 11-7V19a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1Z",
    star: "M11 1.8q1-2 2 0L15.6 8l6.6.4q2.2.2.5 1.8l-5 4.5 1.6 6.4q.4 2-1.4.9L12 18.5 6.1 22q-1.8 1.1-1.4-.9l1.6-6.4-5-4.5Q-.4 8.6 1.8 8.4L8.4 8Z",
    search: "M10 1a9 9 0 1 0 5.2 16.3l5.8 5.8 2.1-2.1-5.8-5.8A9 9 0 0 0 10 1Zm0 2.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Z",
    plus: "M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3Zm-7 18v-2q0-4 7-4t7 4v2Zm16-12V5h2.5v4H23v2.5h-3.5V15H17v-3.5h-3.5V9Z",
    plane: "M2 10 21.3 2q2.1-.8 1.6 1.8l-3.7 17.4q-.4 1.6-1.8.6l-6-4.5-2.9 2.8q-.7.7-.7-.5l.5-5L18.6 5.7 6.1 13.4l-4.3-1.5Q-.6 11 2 10Z",
    music: "M21 1v15.3A4 3.5-20 1 1 18 13V6L9 8v10.3A4 3.5-20 1 1 6 15V4.5Z",
    pin: "M17 1 23 7l-2 1-1.5-.5-5 6V18l-.8.8L10 15l-9 8 7.8-9.2L5 10l.8-.8h4.5l6-5L16 3Z",
    reply: "M1 10.5 10 3v5.1C19 8.1 22.7 13 23 21c-2.2-5.1-6-7.5-13-7.5v5Z",
    retweet: "M0 9.5 5.3 3l5.3 6.5H7V17h6l2.2 3H6q-2.2 0-2.2-2V9.5ZM24 14.5 18.7 21l-5.3-6.5H17V7h-6L8.8 4H18q2.2 0 2.2 2v8.5Z"
  };

  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const path = document.createElementNS(ns, "path");
    svg.setAttribute("class", "zv-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", paths[name]);
    svg.append(path);
    return svg;
  }

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = "zv-" + className;
    node.append(...children);
    if (tag === "button") node.type = "button";
    return node;
  }

  function labeled(node, label) {
    node.title = label;
    node.setAttribute("aria-label", label);
    return node;
  }

  function link(url, className, ...children) {
    if (!/^https?:\/\//i.test(url)) return el("span", className, ...children);
    const anchor = el("a", className, ...children);
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    return anchor;
  }

  function picture(path, className, alt = "") {
    const image = el("img", className);
    image.alt = alt;
    image.draggable = false;
    image.src = path;
    return image;
  }

  // Keep the author's exact text, including punctuation outside each link.
  function appendText(node, text) {
    const urls = /(?:https?:\/\/|\bt\.me\/)[^\s()<>"]*[^\s()<>".,:;!?]/gi;
    let start = 0;
    for (const match of text.matchAll(urls)) {
      const value = match[0];
      const url = /^t\.me\//i.test(value) ? "https://" + value : value;
      node.append(text.slice(start, match.index), link(url, "", value));
      start = match.index + value.length;
    }
    node.append(text.slice(start));
  }

  function makePost(text, friend) {
    const minute = Math.floor(Math.random() * 10 * 24 * 60);
    return {
      text,
      friend,
      date: new Date(2025, 9, 1, 0, minute),
      likes: 1 + Math.floor(Math.random() * 22),
      reposts: 1 + Math.floor(Math.random() * 22),
      liked: false,
      reposted: false
    };
  }

  function timestamp(date) {
    const pad = n => String(n).padStart(2, "0");
    const clock = pad(date.getHours()) + ":" + pad(date.getMinutes());
    const time = el("time", "date", date.getDate() + " окт. 2025, " + clock);
    time.dateTime = "2025-10-" + pad(date.getDate()) + "T" + clock;
    return time;
  }

  window.mountProfile = function mountProfile(root, config) {
    const person = config.profile;
    const handle = "@" + person.username;
    const posts = config.friends.map(friend => makePost(friend.text, friend));
    posts.sort((a, b) => b.date - a.date);
    posts.unshift(makePost(config.pinned_post_text));

    const page = el("section", "page");
    page.lang = "ru";
    page.setAttribute("aria-label", "zvezda.chan — " + handle);
    const home = el("button", "home", icon("home"), el("span", "", "Главная"));
    const messages = link(person.telegram, "messages", icon("mail"), el("span", "", "Сообщения"));
    labeled(home, "Главная");
    labeled(messages, "Написать в Telegram");
    const brand = el("span", "brand", icon("star"));
    brand.title = "zvezda.chan";
    const query = el("input", "query");
    query.type = "search";
    query.placeholder = "Поиск по твитам";
    query.setAttribute("aria-label", query.placeholder);
    const search = el("label", "search", query, icon("search"));
    const bar = el("nav", "bar", el("div", "bar-inner", home, messages, brand, search));

    const identity = el("div", "identity",
      el("h1", "name", person.username),
      el("div", "handle", handle)
    );
    const sidebar = el("div", "bio",
      picture(person.avatar, "portrait", "Аватар " + person.username),
      identity,
      el("p", "summary", person.bio),
      el("div", "contacts",
        link(person.soundcloud, "contact", icon("music"), "SoundCloud"),
        link(person.telegram, "contact", icon("plane"), "Telegram")
      )
    );

    sidebar.setAttribute("role", "group");
    sidebar.setAttribute("aria-label", "Профиль " + person.username);
    const filters = [
      { title: "Твиты", test: () => true },
      { title: "Друзья", test: post => Boolean(post.friend) },
      { title: "Избранное", test: post => post.liked }
    ];
    let current = filters[0];
    const stats = el("div", "stats");
    for (const filter of filters) {
      filter.count = el("strong", "count", posts.filter(filter.test).length);
      filter.button = el("button", "filter", filter.title, filter.count);
      filter.button.addEventListener("click", () => select(filter));
      stats.append(filter.button);
    }
    const follow = link(person.channel, "follow", icon("plus"), "Читать канал");
    labeled(follow, "Читать канал в Telegram");
    stats.append(follow);

    const feed = el("section", "feed");
    feed.setAttribute("aria-label", "Твиты");
    const status = el("div", "status");
    status.setAttribute("role", "status");
    const empty = el("p", "empty");
    const reset = el("button", "reset", "Показать все твиты");
    const noPosts = el("div", "no-posts", empty, reset);
    const grid = el("div", "grid", sidebar, feed);
    page.append(bar, picture(person.cover, "cover"), el("div", "strip", stats), grid, status);
    root.replaceChildren(page);

    function reaction(post, favorite) {
      const key = favorite ? "liked" : "reposted";
      const count = favorite ? post.likes : post.reposts;
      const name = favorite ? "star" : "retweet";
      const value = el("span", "", count);
      const button = el("button", name, icon(name), value);
      const label = favorite ? "В избранное" : "Репост";
      labeled(button, label + " (только на этой странице)");
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        post[key] = !post[key];
        button.setAttribute("aria-pressed", String(post[key]));
        value.textContent = count + Number(post[key]);
        if (favorite) {
          const favorites = filters[2];
          favorites.count.textContent = posts.filter(favorites.test).length;
          if (current === favorites) {
            updateFeed();
            const next = feed.querySelector("article:not([hidden]) .zv-star") || reset;
            next.focus();
          }
        }
      });
      return button;
    }

    for (const post of posts) {
      const article = el("article", "tweet");
      if (!post.friend) {
        article.append(el("div", "pin", icon("pin"), "Закреплённый твит"));
      }
      const author = el("header", "byline",
        el("strong", "author", person.username),
        el("span", "username", handle),
        timestamp(post.date)
      );
      const body = el("p", "body");
      if (post.friend) {
        const mention = "@" + post.friend.username.replace(/^@/, "");
        body.append(link(post.friend.link, "mention", mention), " ");
      }
      appendText(body, post.text);
      const reply = labeled(link(person.telegram, "reply", icon("reply")), "Ответить в Telegram");
      const actions = el("div", "actions", reply, reaction(post, false), reaction(post, true));
      article.append(picture(person.avatar, "avatar"), el("div", "text", author, body, actions));
      feed.append(article);
      post.element = article;
      post.search = (handle + " " + body.textContent).toLocaleLowerCase("ru");
    }
    feed.append(noPosts);

    function updateFeed() {
      const term = query.value.trim().toLocaleLowerCase("ru");
      let total = 0;
      for (const post of posts) {
        const show = current.test(post) && post.search.includes(term);
        post.element.hidden = !show;
        if (show) total++;
      }
      status.textContent = "Твитов в ленте: " + total;
      noPosts.hidden = total > 0;
      empty.textContent = term ? "Ничего не найдено" : "В избранном пока нет твитов";
    }

    function showResults() {
      // Scroll only the simulated browser. A short viewport may not show
      // the first result until the full profile header has moved offscreen.
      page.scrollTop = feed.offsetTop - bar.offsetHeight - 8;
    }

    function select(filter, fromHeader = false) {
      current = filter;
      for (const item of filters) {
        item.button.setAttribute("aria-pressed", String(item === current));
      }
      query.value = "";
      updateFeed();
      if (!fromHeader && feed.offsetTop + 72 > page.clientHeight) showResults();
      else page.scrollTop = 0;
    }

    function showHome() {
      select(filters[0], true);
    }

    query.addEventListener("input", () => {
      updateFeed();
      if (query.value) showResults();
      else page.scrollTop = 0;
    });
    home.addEventListener("click", showHome);
    reset.addEventListener("click", () => {
      showHome();
      home.focus();
    });
    showHome();
    return { home: showHome };
  };
})();
