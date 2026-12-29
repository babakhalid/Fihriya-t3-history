/**
 * What pandoc does to a paper on its way to Word or to a printed page, so that both come out alike:
 * the title and what follows it become a cover, the contents page lists the real headings, and the
 * HTML that Markdown allows is kept. Pandoc runs Lua only.
 */
export const EXPORT_FILTER = String.raw`
local stringify = pandoc.utils.stringify
local word = FORMAT == "docx"
local cover, contents, label, logo, chapters

local function styled(name, content)
  return pandoc.Div(content, pandoc.Attr("", { name }, { ["custom-style"] = name }))
end
local function openxml(text) return pandoc.RawBlock("openxml", text) end
local function xml(text)
  return (text:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"))
end

local function read(doc)
  local function text(key) return doc.meta[key] and stringify(doc.meta[key]) or nil end
  cover, contents = text("cover") == "true", text("contents")
  label, logo, chapters = text("label"), text("logo"), text("chapters") == "true"
end

-- HTML in Markdown: a block is read as what it says, and these tags inside a line are kept in Word.
local function rawBlock(el)
  if word and el.format:match("html") then return pandoc.read(el.text, "html").blocks end
end
local pairs_of = { sub = pandoc.Subscript, sup = pandoc.Superscript, u = pandoc.Underline }
local function inlines(list)
  if not word then return nil end
  local out, i = pandoc.Inlines({}), 1
  while i <= #list do
    local el = list[i]
    local tag = el.t == "RawInline" and el.text:lower():match("^<%s*(%a+)[^>]*>$")
    if tag == "br" then
      out:insert(pandoc.LineBreak())
    elseif tag and pairs_of[tag] then
      local inner, j = pandoc.Inlines({}), i + 1
      while j <= #list and not (list[j].t == "RawInline" and list[j].text:lower() == "</" .. tag .. ">") do
        inner:insert(list[j])
        j = j + 1
      end
      out:insert(pairs_of[tag](inner))
      i = j
    else
      out:insert(el)
    end
    i = i + 1
  end
  return out
end

-- A picture alone in a paragraph is a figure, and its text the caption.
local function para(el)
  local image = el.content[1]
  if #el.content == 1 and image.t == "Image" and #image.caption > 0 then
    return pandoc.Figure({ pandoc.Plain({ image }) }, { pandoc.Plain(image.caption) })
  end
end

-- Word wants to be told how wide columns are; the more text, the wider, within reason.
local function tableWidths(el)
  if not word then
    el.colspecs = el.colspecs:map(function(spec) return { spec[1], nil } end)
    return el
  end
  local weight = {}
  for i = 1, #el.colspecs do weight[i] = 6 end
  local function measure(rows)
    for _, row in ipairs(rows) do
      for i, cell in ipairs(row.cells) do
        local text = stringify(cell.contents)
        local size = math.min(utf8.len(text) or #text, 60)
        for piece in text:gmatch("%S+") do size = math.max(size, (utf8.len(piece) or #piece) * 1.4) end
        weight[i] = math.max(weight[i] or 6, size)
      end
    end
  end
  measure(el.head.rows)
  for _, body in ipairs(el.bodies) do measure(body.body) end
  local total = 0
  for i = 1, #el.colspecs do weight[i] = math.sqrt(weight[i]) total = total + weight[i] end
  for i, spec in ipairs(el.colspecs) do el.colspecs[i] = { spec[1], weight[i] / total } end
  return el
end

local function contentsList(headings)
  if not word then
    local lines = pandoc.List()
    for _, h in ipairs(headings) do
      lines:insert(pandoc.Div(
        { pandoc.Plain({ pandoc.Link(h.content, "#" .. h.mark), pandoc.Span({}, pandoc.Attr("", { "page" }, { mark = h.mark })) }) },
        pandoc.Attr("", { "entry", "level" .. h.level })))
    end
    return { pandoc.Div(lines, pandoc.Attr("", { "contents" })) }
  end
  -- A field: Word fills in the page numbers when the file is opened.
  local out = pandoc.List()
  for i, h in ipairs(headings) do
    local start = i > 1 and "" or
      '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
    local finish = i < #headings and "" or '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    out:insert(openxml('<w:p><w:pPr><w:pStyle w:val="TOC' .. h.level .. '"/></w:pPr>' .. start ..
      '<w:r><w:t xml:space="preserve">' .. xml(stringify(h.content)) .. '</w:t></w:r>' .. finish .. '</w:p>'))
  end
  return out
end

local function layout(doc)
  local blocks, first = doc.blocks, doc.blocks[1]
  local titles = 0
  for _, b in ipairs(blocks) do if b.t == "Header" and b.level == 1 then titles = titles + 1 end end
  local title = nil
  -- One heading of the first level, at the top: that is the title, and the next level the chapters.
  if first and first.t == "Header" and first.level == 1 and titles == 1 then
    title = first
    blocks:remove(1)
    for _, b in ipairs(blocks) do if b.t == "Header" then b.level = b.level - 1 end end
  end

  local marks = 0
  local headings = pandoc.List()
  for _, b in ipairs(blocks) do
    if b.t == "Header" and b.level <= 2 then
      marks = marks + 1
      if stringify(b.content) ~= contents then
        headings:insert({ content = b.content:clone(), level = b.level, mark = "fihriya-" .. marks })
      end
      if not word then b.content:insert(1, pandoc.Span({}, pandoc.Attr("fihriya-" .. marks))) end
    end
  end

  local out = pandoc.List()
  if title then
    local front = pandoc.List()
    if cover and logo then front:insert(styled("CoverLogo", { pandoc.Para({ pandoc.Image({}, logo) }) })) end
    if cover and label then front:insert(styled("CoverLabel", { pandoc.Para({ pandoc.Str(label) }) })) end
    front:insert(styled("Title", { pandoc.Para(title.content) }))
    while cover and blocks[1] and blocks[1].t ~= "Header" do
      local block = blocks:remove(1)
      -- The lines about the author stay lines.
      front:insert(styled("CoverText", { block:walk({ SoftBreak = function() return pandoc.LineBreak() end }) }))
    end
    if word then
      out:extend(front)
      if cover and not chapters then out:insert(openxml('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')) end
    else
      out:insert(pandoc.Div(front, pandoc.Attr("", { cover and "cover" or "front" })))
    end
    doc.meta.pagetitle = stringify(title.content)
  end

  local skipping = nil
  for _, b in ipairs(blocks) do
    if skipping and b.t == "Header" and b.level <= skipping then skipping = nil end
    if not skipping then out:insert(b) end
    if b.t == "Header" and contents and pandoc.utils.stringify(b.content) == contents then
      skipping = b.level
      out:extend(contentsList(headings))
    end
  end
  doc.blocks = out
  return doc
end

return {
  { Pandoc = function(doc) read(doc) end },
  { RawBlock = rawBlock, Inlines = inlines },
  { Para = para, Table = tableWidths },
  { Pandoc = layout },
}
`;
